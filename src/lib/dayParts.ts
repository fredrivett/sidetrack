// The parts of a day on the Brief: morning from the 4am turnover
// (DAY_START_HOUR), afternoon from noon, evening from 6pm to the next
// turnover, in the viewer's own time. Someone puts an item in a part
// (core/dayPlans.ts); one they haven't sits in the part it is now, and so
// does one put in a part that's passed: it's still to do. One ticked off
// stays where it was when it was ticked (DayTimeline): in its part, unless
// that had passed, then in the part it was ticked off in.

import { DAY_START_HOUR } from "./time";

export const DAY_PARTS = ["morning", "afternoon", "evening"] as const;
export type DayPart = (typeof DAY_PARTS)[number];

export const isDayPart = (v: unknown): v is DayPart => DAY_PARTS.includes(v as DayPart);

/** The hour each part starts, local time; evening runs past midnight to the turnover. */
export const PART_STARTS: Record<DayPart, number> = { morning: DAY_START_HOUR, afternoon: 12, evening: 18 };

/** The part of the day it is at `now`, in `timeZone`, or the viewer's own. */
export function partOfDay(now: Date, timeZone?: string): DayPart {
  const h = timeZone
    ? Number(new Intl.DateTimeFormat("en-GB", { timeZone, hour: "2-digit", hourCycle: "h23" }).format(now))
    : now.getHours();
  return h >= PART_STARTS.evening || h < DAY_START_HOUR ? "evening" : h >= PART_STARTS.afternoon ? "afternoon" : "morning";
}

/** Where an item shows: the part it was put in, unless that's passed or it has none, then now's. */
export function shownPart(planned: DayPart | undefined, now: DayPart): DayPart {
  return planned && DAY_PARTS.indexOf(planned) > DAY_PARTS.indexOf(now) ? planned : now;
}
