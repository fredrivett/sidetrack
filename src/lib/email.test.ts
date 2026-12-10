import { describe, expect, it } from "vitest";
import {
  deliverInviteEmail,
  deliverComeBackEmail,
  deliverJoinInviteEmail,
  deliverMentionEmail,
  deliverPasswordResetEmail,
  deliverWelcomeEmail,
  deliverSignupNotificationEmail,
  LINK_REMOVED,
  redactSmtpUrl,
  type EmailRecord,
  type OutboundEmail,
} from "./email";
import { isFredsInstance } from "./env";

const RESET = { to: "fred@example.com", url: "https://s.example.com/reset" };
const INVITE = {
  to: "bob@example.com",
  inviterName: "Fred",
  projectName: "Engineering",
  url: "https://s.example.com",
};

function fetchStub(response: Partial<Response>) {
  const calls: { url: string; init: RequestInit }[] = [];
  const fn = (async (url: unknown, init?: RequestInit) => {
    calls.push({ url: String(url), init: init ?? {} });
    return {
      ok: true,
      status: 200,
      text: async () => "",
      ...response,
    } as Response;
  }) as typeof fetch;
  return { fn, calls };
}

function smtpStub() {
  const calls: { smtpUrl: string; message: OutboundEmail }[] = [];
  const fn = async (smtpUrl: string, message: OutboundEmail) => {
    calls.push({ smtpUrl, message });
  };
  return { fn, calls };
}

const noEnv = {
  SMTP_URL: undefined,
  RESEND_API_KEY: undefined,
  EMAIL_FROM: undefined,
};

describe("deliverPasswordResetEmail", () => {
  it("logs the link (and sends nothing) when no transport is configured", async () => {
    const { fn, calls } = fetchStub({});
    const smtp = smtpStub();
    const logged: string[] = [];
    await deliverPasswordResetEmail(RESET, {
      env: noEnv,
      fetchFn: fn,
      log: (m) => logged.push(m),
      sendSmtp: smtp.fn,
    });
    expect(calls).toHaveLength(0);
    expect(smtp.calls).toHaveLength(0);
    expect(logged).toHaveLength(1);
    expect(logged[0]).toContain(RESET.to);
    expect(logged[0]).toContain(RESET.url);
  });

  it("sends over SMTP when SMTP_URL is set, defaulting the from address", async () => {
    const { fn, calls } = fetchStub({});
    const smtp = smtpStub();
    await deliverPasswordResetEmail(RESET, {
      env: { ...noEnv, SMTP_URL: "smtp://localhost:1025" },
      fetchFn: fn,
      log: () => {},
      sendSmtp: smtp.fn,
    });
    expect(calls).toHaveLength(0); // never touches Resend
    expect(smtp.calls).toHaveLength(1);
    expect(smtp.calls[0].smtpUrl).toBe("smtp://localhost:1025");
    expect(smtp.calls[0].message.to).toBe(RESET.to);
    expect(smtp.calls[0].message.from).toBe(
      "Sidetrack <no-reply@sidetrack.local>",
    );
    expect(smtp.calls[0].message.text).toContain(RESET.url);
  });

  it("uses EMAIL_FROM over SMTP when one is provided", async () => {
    const { fn } = fetchStub({});
    const smtp = smtpStub();
    await deliverPasswordResetEmail(RESET, {
      env: {
        ...noEnv,
        SMTP_URL: "smtp://localhost:1025",
        EMAIL_FROM: "Custom <hi@example.com>",
      },
      fetchFn: fn,
      log: () => {},
      sendSmtp: smtp.fn,
    });
    expect(smtp.calls[0].message.from).toBe("Custom <hi@example.com>");
  });

  it("prefers SMTP over Resend so a stray key can't leak real mail in dev", async () => {
    const { fn, calls } = fetchStub({});
    const smtp = smtpStub();
    await deliverPasswordResetEmail(RESET, {
      env: {
        SMTP_URL: "smtp://localhost:1025",
        RESEND_API_KEY: "re_123",
        EMAIL_FROM: "Sidetrack <no-reply@sidetrack.it>",
      },
      fetchFn: fn,
      log: () => {},
      sendSmtp: smtp.fn,
    });
    expect(smtp.calls).toHaveLength(1);
    expect(calls).toHaveLength(0);
  });

  it("posts to Resend with the configured key and from address", async () => {
    const { fn, calls } = fetchStub({});
    const smtp = smtpStub();
    await deliverPasswordResetEmail(RESET, {
      env: {
        SMTP_URL: undefined,
        RESEND_API_KEY: "re_123",
        EMAIL_FROM: "Sidetrack <no-reply@sidetrack.it>",
      },
      fetchFn: fn,
      log: () => {},
      sendSmtp: smtp.fn,
    });
    expect(smtp.calls).toHaveLength(0);
    expect(calls).toHaveLength(1);
    expect(calls[0].url).toBe("https://api.resend.com/emails");
    expect(calls[0].init.headers).toMatchObject({
      Authorization: "Bearer re_123",
    });
    const body = JSON.parse(String(calls[0].init.body));
    expect(body.from).toBe("Sidetrack <no-reply@sidetrack.it>");
    expect(body.to).toEqual([RESET.to]);
    expect(body.text).toContain(RESET.url);
  });

  it("throws when Resend rejects the send", async () => {
    const { fn } = fetchStub({
      ok: false,
      status: 422,
      text: async () => "invalid from",
    });
    const smtp = smtpStub();
    await expect(
      deliverPasswordResetEmail(RESET, {
        env: { SMTP_URL: undefined, RESEND_API_KEY: "re_123", EMAIL_FROM: "bad" },
        fetchFn: fn,
        log: () => {},
        sendSmtp: smtp.fn,
      }),
    ).rejects.toThrow(/Resend rejected.*422.*invalid from/);
  });
});

describe("deliverJoinInviteEmail", () => {
  const sent = async (invite: Partial<Parameters<typeof deliverJoinInviteEmail>[0]>) => {
    const smtp = smtpStub();
    await deliverJoinInviteEmail(
      { to: "jo@example.com", inviterName: "Fred", url: "https://x.test/invite/tok", places: [], within: null, days: 30, ...invite },
      { env: { ...noEnv, SMTP_URL: "smtp://localhost:1025" }, fetchFn: fetchStub({}).fn, log: () => {}, sendSmtp: smtp.fn },
    );
    return smtp.calls[0].message;
  };

  it("says whose day they're invited to see, with the link on its own line", async () => {
    const { to, subject, text } = await sent({ places: ["Home", "Life"], within: "week" });
    expect(to).toBe("jo@example.com");
    expect(subject).toBe("Fred wants to share their week with you");
    expect(text).toContain("what they're getting done this week");
    expect(text).toContain("\n\nJoin here: https://x.test/invite/tok\n\n");
    expect(text).toContain("works for 30 days");
  });

  it("invites a friend to join without saying anything is shared", async () => {
    const { subject, text } = await sent({});
    expect(subject).toBe("Fred invited you to Sidetrack");
    expect(text).toMatch(/^Fred invited you to join them on Sidetrack\./);
    expect(text).not.toMatch(/share/);
  });
});

describe("deliverInviteEmail", () => {
  it("logs the link (and sends nothing) when no transport is configured", async () => {
    const { fn, calls } = fetchStub({});
    const smtp = smtpStub();
    const logged: string[] = [];
    await deliverInviteEmail(INVITE, {
      env: noEnv,
      fetchFn: fn,
      log: (m) => logged.push(m),
      sendSmtp: smtp.fn,
    });
    expect(calls).toHaveLength(0);
    expect(smtp.calls).toHaveLength(0);
    expect(logged[0]).toContain(INVITE.to);
    expect(logged[0]).toContain(INVITE.url);
  });

  it("sends over SMTP, naming the inviter and project in the body", async () => {
    const { fn } = fetchStub({});
    const smtp = smtpStub();
    await deliverInviteEmail(INVITE, {
      env: { ...noEnv, SMTP_URL: "smtp://localhost:1025" },
      fetchFn: fn,
      log: () => {},
      sendSmtp: smtp.fn,
    });
    expect(smtp.calls).toHaveLength(1);
    expect(smtp.calls[0].message.to).toBe(INVITE.to);
    expect(smtp.calls[0].message.subject).toContain("Fred");
    expect(smtp.calls[0].message.text).toContain("Engineering");
    expect(smtp.calls[0].message.text).toContain(INVITE.url);
  });

  it("says a space invite is to a space, not a list", async () => {
    const smtp = smtpStub();
    await deliverInviteEmail(
      { ...INVITE, projectName: "Household", kind: "space" },
      {
        env: { ...noEnv, SMTP_URL: "smtp://localhost:1025" },
        fetchFn: fetchStub({}).fn,
        log: () => {},
        sendSmtp: smtp.fn,
      },
    );
    const { subject, text } = smtp.calls[0].message;
    expect(subject).toBe("Fred invited you to a Sidetrack space");
    expect(text).toContain('join the space "Household"');
  });

  it("says when they'll only view or comment, and not for an editor", async () => {
    const text = async (role: "viewer" | "commenter" | "editor") => {
      const smtp = smtpStub();
      await deliverInviteEmail(
        { ...INVITE, role },
        {
          env: { ...noEnv, SMTP_URL: "smtp://localhost:1025" },
          fetchFn: fetchStub({}).fn,
          log: () => {},
          sendSmtp: smtp.fn,
        },
      );
      return smtp.calls[0].message.text;
    };
    expect(await text("viewer")).toContain('"Engineering" in Sidetrack, as a viewer.');
    expect(
      await (async () => {
        const smtp = smtpStub();
        await deliverInviteEmail(
          { ...INVITE, role: "viewer", onlyMine: true },
          { env: { ...noEnv, SMTP_URL: "smtp://localhost:1025" }, fetchFn: fetchStub({}).fn, log: () => {}, sendSmtp: smtp.fn },
        );
        return smtp.calls[0].message.text;
      })(),
    ).toContain(`"Engineering" in Sidetrack, as a viewer of ${INVITE.inviterName}'s items.`);
    expect(
      await (async () => {
        const smtp = smtpStub();
        await deliverInviteEmail(
          { ...INVITE, role: "commenter", onlyMine: true, within: "today" },
          { env: { ...noEnv, SMTP_URL: "smtp://localhost:1025" }, fetchFn: fetchStub({}).fn, log: () => {}, sendSmtp: smtp.fn },
        );
        return smtp.calls[0].message.text;
      })(),
    ).toContain(`"Engineering" in Sidetrack, as a commenter of ${INVITE.inviterName}'s day.`);
    expect(await text("commenter")).toContain("as a commenter.");
    expect(await text("editor")).toContain('collaborate on "Engineering"');
    expect(await text("editor")).not.toContain(" as ");
  });

  it("names every place one invite covers, and what they'll do in each", async () => {
    const smtp = smtpStub();
    await deliverInviteEmail(
      {
        ...INVITE,
        places: [
          { name: "Home", kind: "list", role: "editor" },
          { name: "Health", kind: "list", role: "viewer" },
          { name: "Family", kind: "space", role: "commenter" },
        ],
      },
      {
        env: { ...noEnv, SMTP_URL: "smtp://localhost:1025" },
        fetchFn: fetchStub({}).fn,
        log: () => {},
        sendSmtp: smtp.fn,
      },
    );
    const { subject, text } = smtp.calls[0].message;
    expect(subject).toBe(`${INVITE.inviterName} invited you to Sidetrack`);
    expect(text).toContain(
      `invited you to "Home", "Health" (as a viewer) and "Family" (a space, as a commenter) in Sidetrack.`,
    );
  });

  it("labels a Resend rejection as the invite email", async () => {
    const { fn } = fetchStub({
      ok: false,
      status: 422,
      text: async () => "bad",
    });
    const smtp = smtpStub();
    await expect(
      deliverInviteEmail(INVITE, {
        env: { SMTP_URL: undefined, RESEND_API_KEY: "re_123", EMAIL_FROM: "x" },
        fetchFn: fn,
        log: () => {},
        sendSmtp: smtp.fn,
      }),
    ).rejects.toThrow(/Resend rejected the invite email.*422/);
  });
});

describe("deliverSignupNotificationEmail", () => {
  it("emails the operator, not the new user, naming who signed up", async () => {
    const { fn } = fetchStub({});
    const smtp = smtpStub();
    await deliverSignupNotificationEmail(
      { to: "fred@example.com", name: "Ada", email: "ada@example.com", username: "ada", userNumber: 42 },
      { env: { ...noEnv, SMTP_URL: "smtp://localhost:1025" }, fetchFn: fn, log: () => {}, sendSmtp: smtp.fn },
    );
    expect(smtp.calls).toHaveLength(1);
    expect(smtp.calls[0].message.to).toBe("fred@example.com");
    expect(smtp.calls[0].message.subject).toBe("Sidetrack signup #42: Ada");
    expect(smtp.calls[0].message.text).toContain("ada@example.com");
    expect(smtp.calls[0].message.text).toContain("@ada");
    expect(smtp.calls[0].message.text).toContain("User #42");
    expect(smtp.calls[0].message.replyTo).toBe("ada@example.com");
    expect(smtp.calls[0].message.text).not.toContain("Invited by");
  });

  it("names who invited them, linking both people to their rows on /admin", async () => {
    const smtp = smtpStub();
    await deliverSignupNotificationEmail(
      { to: "fred@example.com", name: "Ada", email: "ada@example.com", username: "ada", userNumber: 3, invitedBy: "Grace", baseUrl: "https://sidetrack.example" },
      { env: { ...noEnv, SMTP_URL: "smtp://localhost:1025" }, fetchFn: fetchStub({}).fn, log: () => {}, sendSmtp: smtp.fn },
    );
    const { text } = smtp.calls[0].message;
    expect(text).toContain("Ada just signed up to Sidetrack, invited by @Grace.");
    expect(text).toContain("Username: @ada (https://sidetrack.example/admin#@ada)");
    expect(text).toContain("Invited by: @Grace (https://sidetrack.example/admin#@grace)");
  });

  it("sets the new user as reply-to over Resend too", async () => {
    const { fn, calls } = fetchStub({});
    await deliverSignupNotificationEmail(
      { to: "fred@example.com", name: "Ada", email: "ada@example.com", username: null, userNumber: 2 },
      {
        env: { ...noEnv, RESEND_API_KEY: "re_test", EMAIL_FROM: "Sidetrack <hi@example.com>" },
        fetchFn: fn,
        log: () => {},
        sendSmtp: smtpStub().fn,
      },
    );
    const body = JSON.parse(String(calls[0].init.body));
    expect(body.to).toEqual(["fred@example.com"]);
    expect(body.reply_to).toBe("ada@example.com");
  });
});

describe("the record of each email", () => {
  const recorder = () => {
    const records: EmailRecord[] = [];
    return { records, record: (r: EmailRecord) => void records.push(r) };
  };
  const smtpDeps = (record: (r: EmailRecord) => void, smtp = smtpStub()) => ({
    env: { ...noEnv, SMTP_URL: "smtp://localhost:1025" },
    fetchFn: fetchStub({}).fn,
    log: () => {},
    sendSmtp: smtp.fn,
    record,
  });

  it("keeps the text, with a reset's link taken out", async () => {
    const { records, record } = recorder();
    const smtp = smtpStub();
    const url = "https://s.example.com/reset-password/tok_secret123";
    await deliverPasswordResetEmail({ to: "fred@example.com", url }, smtpDeps(record, smtp));
    // They get the link; only the record goes without.
    expect(smtp.calls[0].message.text).toContain(`Reset it here: ${url}`);
    expect(records).toHaveLength(1);
    expect(records[0]).toMatchObject({ kind: "password-reset", to: "fred@example.com", status: "sent", error: null });
    expect(records[0].subject).toBe("Reset your Sidetrack password");
    expect(records[0].text).toContain(`Reset it here: ${LINK_REMOVED}`);
    expect(records[0].text).not.toContain("tok_secret123");
  });

  it("takes out an invite to join's link, and keeps the rest of the text", async () => {
    const { records, record } = recorder();
    const url = "https://s.example.com/join/inv_secret456";
    await deliverJoinInviteEmail(
      { to: "bob@example.com", inviterName: "Fred", url, places: ["Home"], within: null, days: 7 },
      smtpDeps(record),
    );
    expect(records[0].kind).toBe("join-invite");
    expect(records[0].text).not.toContain("inv_secret456");
    expect(records[0].text).toContain("Fred invited you to Sidetrack, to share Home.");
  });

  it("keeps a welcome whole", async () => {
    const { records, record } = recorder();
    await deliverWelcomeEmail({ to: "ada@example.com", name: "Ada", baseUrl: "https://s.example.com" }, smtpDeps(record));
    expect(records[0].kind).toBe("welcome");
    expect(records[0].text).toContain("https://s.example.com/brief");
  });

  it("says when it was only logged, for want of a transport", async () => {
    const { records, record } = recorder();
    await deliverWelcomeEmail(
      { to: "ada@example.com", name: "Ada", baseUrl: "https://s.example.com" },
      { env: noEnv, fetchFn: fetchStub({}).fn, log: () => {}, sendSmtp: smtpStub().fn, record },
    );
    expect(records[0].status).toBe("logged");
  });

  it("records a failed send with its error, and still throws", async () => {
    const { records, record } = recorder();
    await expect(
      deliverWelcomeEmail(
        { to: "ada@example.com", name: "Ada", baseUrl: "https://s.example.com" },
        {
          env: { ...noEnv, RESEND_API_KEY: "re_test", EMAIL_FROM: "Sidetrack <hi@s.example.com>" },
          fetchFn: fetchStub({ ok: false, status: 422, text: async () => "bad from" }).fn,
          log: () => {},
          sendSmtp: smtpStub().fn,
          record,
        },
      ),
    ).rejects.toThrow("Resend rejected the welcome email (422)");
    expect(records).toHaveLength(1);
    expect(records[0]).toMatchObject({ status: "failed", error: expect.stringContaining("bad from") });
  });

  it("sends the email even when it can't be recorded", async () => {
    const smtp = smtpStub();
    const broken = () => {
      throw new Error("disk full");
    };
    await deliverWelcomeEmail(
      { to: "ada@example.com", name: "Ada", baseUrl: "https://s.example.com" },
      smtpDeps(broken, smtp),
    );
    expect(smtp.calls).toHaveLength(1);
  });
});

describe("deliverComeBackEmail", () => {
  const send = async (replyTo?: string) => {
    const smtp = smtpStub();
    await deliverComeBackEmail(
      { to: "ada@example.com", name: "Ada Lovelace", baseUrl: "https://s.example.com", replyTo },
      { env: { ...noEnv, SMTP_URL: "smtp://localhost:1025" }, fetchFn: fetchStub({}).fn, log: () => {}, sendSmtp: smtp.fn },
    );
    return smtp.calls[0].message;
  };

  it("asks what got in the way, linking their Brief", async () => {
    const message = await send("fred@example.com");
    expect(message.subject).toBe("Anything get in the way?");
    expect(message.text).toMatch(/^Hey Ada,\n\nFred again\./);
    expect(message.text).toContain("I'd really like to know: just reply to this.");
    expect(message.text).toContain("on your mind most: https://s.example.com/brief");
    expect(message.text).toMatch(/\(This is the only one of these you'll get\.\)$/);
    expect(message.replyTo).toBe("fred@example.com");
  });

  it("points at the feedback icon when replies reach nobody", async () => {
    const message = await send();
    expect(message.text).toContain("I'd really like to know: hit the feedback icon in the app.");
    expect(message.replyTo).toBeUndefined();
  });
});

describe("deliverWelcomeEmail", () => {
  const welcome = {
    to: "ada@example.com",
    name: "Ada Lovelace",
    baseUrl: "https://s.example.com",
  };
  const send = async (extra: { replyTo?: string; personal?: boolean } = {}) => {
    const smtp = smtpStub();
    await deliverWelcomeEmail(
      { ...welcome, ...extra },
      { env: { ...noEnv, SMTP_URL: "smtp://localhost:1025" }, fetchFn: fetchStub({}).fn, log: () => {}, sendSmtp: smtp.fn },
    );
    return smtp.calls[0].message;
  };

  it("greets them by first name, linking their Brief", async () => {
    const message = await send({ replyTo: "fred@example.com" });
    expect(message.to).toBe("ada@example.com");
    expect(message.subject).toBe("Welcome to Sidetrack");
    expect(message.text).toMatch(/^Hi Ada,/);
    expect(message.text).toContain("https://s.example.com/brief");
    expect(message.replyTo).toBe("fred@example.com");
    expect(message.text).toContain("just reply to this email");
  });

  it("sends Fred's own letter only when asked", async () => {
    const message = await send({ replyTo: "fred@example.com", personal: true });
    expect(message.text).toMatch(/^Hey Ada,\n\nFred here\./);
    expect(message.text).toMatch(/calmer future!\nFred$/);
    expect(message.replyTo).toBe("fred@example.com");
    expect(message.text).toContain("just reply to this email");
    expect((await send({ replyTo: "fred@example.com" })).text).not.toContain("Fred here");
    // Nobody to reach: it points at the feedback icon alone.
    expect((await send({ personal: true })).text).toContain("If you ever have any issues, hit the feedback icon");
  });

  // Only sidetrack.it is Fred's: a copy someone runs themselves isn't.
  it("knows Fred's instance by its host", () => {
    expect(isFredsInstance("https://sidetrack.it")).toBe(true);
    expect(isFredsInstance("https://sidetrack.it/")).toBe(true);
    expect(isFredsInstance("https://tasks.example.com")).toBe(false);
    expect(isFredsInstance("https://sidetrack.it.example.com")).toBe(false);
    expect(isFredsInstance(undefined)).toBe(false);
  });

  // Without anyone to reach, a reply would go nowhere: it mustn't ask for one.
  it("doesn't ask for a reply when there's nobody to reply to", async () => {
    const message = await send();
    expect(message.replyTo).toBeUndefined();
    expect(message.text).not.toContain("reply");
  });
});

describe("deliverMentionEmail", () => {
  it("links to the item and to where mention emails turn off", async () => {
    const smtp = smtpStub();
    await deliverMentionEmail(
      {
        to: "ada@example.com",
        authorName: "Fred",
        itemRef: "HOM-4",
        itemTitle: "Fix tap",
        body: "@ada can you look?",
        url: "https://s.example.com/brief?item=abc",
        settingsUrl: "https://s.example.com/settings/notifications",
      },
      { env: { ...noEnv, SMTP_URL: "smtp://localhost:1025" }, fetchFn: fetchStub({}).fn, log: () => {}, sendSmtp: smtp.fn },
    );
    const { text } = smtp.calls[0].message;
    expect(text).toContain("Reply here: https://s.example.com/brief?item=abc");
    expect(text).toContain("https://s.example.com/settings/notifications");
  });
});

describe("redactSmtpUrl", () => {
  it("keeps scheme and host:port", () => {
    expect(redactSmtpUrl("smtp://localhost:1025")).toBe("smtp://localhost:1025");
  });

  it("strips embedded credentials so they can't leak into logs", () => {
    const redacted = redactSmtpUrl("smtp://user:s3cret@mail.example.com:587");
    expect(redacted).toBe("smtp://mail.example.com:587");
    expect(redacted).not.toContain("s3cret");
    expect(redacted).not.toContain("user");
  });

  it("falls back to a generic label when the value isn't a URL", () => {
    expect(redactSmtpUrl("not a url")).toBe("the configured SMTP server");
  });
});
