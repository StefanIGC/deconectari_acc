/* eslint-disable */
/**
 * Generated `api` utility.
 *
 * THIS CODE IS AUTOMATICALLY GENERATED.
 *
 * To regenerate, run `npx convex dev`.
 * @module
 */

import type * as auth from "../auth.js";
import type * as authDb from "../authDb.js";
import type * as comments from "../comments.js";
import type * as community from "../community.js";
import type * as communityIncidents from "../communityIncidents.js";
import type * as communityIncidentsDb from "../communityIncidentsDb.js";
import type * as crons from "../crons.js";
import type * as geocoding from "../geocoding.js";
import type * as geocodingDb from "../geocodingDb.js";
import type * as incidents from "../incidents.js";
import type * as lib_session from "../lib/session.js";
import type * as scrape from "../scrape.js";
import type * as userData from "../userData.js";
import type * as userDataDb from "../userDataDb.js";

import type {
  ApiFromModules,
  FilterApi,
  FunctionReference,
} from "convex/server";

declare const fullApi: ApiFromModules<{
  auth: typeof auth;
  authDb: typeof authDb;
  comments: typeof comments;
  community: typeof community;
  communityIncidents: typeof communityIncidents;
  communityIncidentsDb: typeof communityIncidentsDb;
  crons: typeof crons;
  geocoding: typeof geocoding;
  geocodingDb: typeof geocodingDb;
  incidents: typeof incidents;
  "lib/session": typeof lib_session;
  scrape: typeof scrape;
  userData: typeof userData;
  userDataDb: typeof userDataDb;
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
