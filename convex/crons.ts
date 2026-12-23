import { cronJobs } from "convex/server";
import { internal } from "./_generated/api";

const crons = cronJobs();

// Connected Kontar businesses: catch anything a change ping missed.
crons.interval("sync kontar connections", { minutes: 15 }, internal.kontar.syncAll, {});

// Kontar's platform figures for the platform owner's Kontar business.
crons.interval("refresh kontar platform feed", { hours: 1 }, internal.kontar.refreshPlatformFeed, {});

// Sign in with Kontar links nobody confirmed with their emailed code.
crons.interval("clean up pending kontar links", { hours: 1 }, internal.kontar.cleanupPendingLinks, {});

export default crons;
