"use client";

import type { SubItemsChoice } from "@/core/items";
import { createContext, useContext } from "react";
import {
  addAttachmentAction,
  addSubItemAction,
  removeAttachmentAction,
  reorderItemAction,
  setCompletedOnAction,
  setItemParentAction,
  setItemsCollapsedAction,
  startAgentAction,
  stopAgentAction,
  updateItemAction,
} from "@/app/actions";

/**
 * Where the item rows, lists and the item's dialog save the changes they
 * make themselves: editing, assigning people and agents, due dates,
 * dragging, folding a checklist and adding to it. (Ticking, deleting and
 * nesting from a menu go through ItemChangesContext.) The board saves to the
 * server and puts the rows the saves return in (useSavedItems); the landing
 * page's preview board provides local versions, so a visitor can try the
 * real rows and nothing leaves the browser.
 */
export interface ItemSaves {
  updateItem: (id: string, patch: Parameters<typeof updateItemAction>[1]) => Promise<unknown>;
  reorderItem: (id: string, position: string) => Promise<unknown>;
  setItemParent: (id: string, parentId: string | null, position?: string) => Promise<unknown>;
  setItemsCollapsed: (ids: string[], collapsed: boolean) => Promise<unknown>;
  addSubItem: (parentId: string, line: Parameters<typeof addSubItemAction>[1]) => Promise<unknown>;
  startAgent: (itemId: string, agentId: string) => Promise<unknown>;
  stopAgent: (itemId: string, agentId: string) => Promise<unknown>;
  /** Which day (YYYY-MM-DD) a finished item was done; for an open one, what happens to the open work under it. */
  setCompletedOn: (id: string, day: string, subItems?: SubItemsChoice) => Promise<unknown>;
  /** Attach an image, sent as `image` in a form. */
  addAttachment: (itemId: string, form: FormData) => Promise<unknown>;
  removeAttachment: (itemId: string, id: string) => Promise<unknown>;
}

// Each action is looked up when it's called, not when this loads, so a test
// that mocks only the actions it uses can still render the rows.
export const defaultItemSaves: ItemSaves = {
  updateItem: (id, patch) => updateItemAction(id, patch),
  reorderItem: (id, position) => reorderItemAction(id, position),
  setItemParent: (id, parentId, position) => setItemParentAction(id, parentId, position),
  setItemsCollapsed: (ids, collapsed) => setItemsCollapsedAction(ids, collapsed),
  addSubItem: (parentId, line) => addSubItemAction(parentId, line),
  startAgent: (itemId, agentId) => startAgentAction(itemId, agentId),
  stopAgent: (itemId, agentId) => stopAgentAction(itemId, agentId),
  setCompletedOn: (id, day, subItems) => setCompletedOnAction(id, day, subItems),
  addAttachment: (itemId, form) => addAttachmentAction(itemId, form),
  removeAttachment: (itemId, id) => removeAttachmentAction(itemId, id),
};
export const ItemSavesContext = createContext<ItemSaves>(defaultItemSaves);
export const useItemSaves = () => useContext(ItemSavesContext);
