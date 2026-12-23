/* eslint-disable */
/**
 * Generated `api` utility.
 *
 * THIS CODE IS AUTOMATICALLY GENERATED.
 *
 * To regenerate, run `npx convex dev`.
 * @module
 */

import type * as actions from "../actions.js";
import type * as agentChats from "../agentChats.js";
import type * as auth from "../auth.js";
import type * as automations from "../automations.js";
import type * as businesses from "../businesses.js";
import type * as crons from "../crons.js";
import type * as emails from "../emails.js";
import type * as http from "../http.js";
import type * as insights from "../insights.js";
import type * as invoices from "../invoices.js";
import type * as kontar from "../kontar.js";
import type * as lib_currency from "../lib/currency.js";
import type * as lib_kontar from "../lib/kontar.js";
import type * as lib_kontarLink from "../lib/kontarLink.js";
import type * as lib_passcode from "../lib/passcode.js";
import type * as lib_session from "../lib/session.js";
import type * as notifications from "../notifications.js";
import type * as portfolio from "../portfolio.js";
import type * as reset from "../reset.js";
import type * as services from "../services.js";
import type * as staff from "../staff.js";
import type * as transactions from "../transactions.js";

import type {
  ApiFromModules,
  FilterApi,
  FunctionReference,
} from "convex/server";

declare const fullApi: ApiFromModules<{
  actions: typeof actions;
  agentChats: typeof agentChats;
  auth: typeof auth;
  automations: typeof automations;
  businesses: typeof businesses;
  crons: typeof crons;
  emails: typeof emails;
  http: typeof http;
  insights: typeof insights;
  invoices: typeof invoices;
  kontar: typeof kontar;
  "lib/currency": typeof lib_currency;
  "lib/kontar": typeof lib_kontar;
  "lib/kontarLink": typeof lib_kontarLink;
  "lib/passcode": typeof lib_passcode;
  "lib/session": typeof lib_session;
  notifications: typeof notifications;
  portfolio: typeof portfolio;
  reset: typeof reset;
  services: typeof services;
  staff: typeof staff;
  transactions: typeof transactions;
}>;

/**
 * A utility for referencing Convex functions in your app's public API.
 *
 * Usage:
 * ```js
 * const myFunctionReference = api.myModule.myFunction;
 * ```
 */
export declare const api: FilterApi<
  typeof fullApi,
  FunctionReference<any, "public">
>;

/**
 * A utility for referencing Convex functions in your app's internal API.
 *
 * Usage:
 * ```js
 * const myFunctionReference = internal.myModule.myFunction;
 * ```
 */
export declare const internal: FilterApi<
  typeof fullApi,
  FunctionReference<any, "internal">
>;

export declare const components: {};
