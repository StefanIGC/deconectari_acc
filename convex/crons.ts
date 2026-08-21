import { cronJobs } from "convex/server";
import { internal } from "./_generated/api";

const crons = cronJobs();

crons.daily("actualizare zilnica ACC", { hourUTC: 3, minuteUTC: 17 }, internal.scrape.scheduledRefresh);

export default crons;
