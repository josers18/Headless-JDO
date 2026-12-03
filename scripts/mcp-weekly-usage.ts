import { readWeeklyUsage } from "../lib/mcp/weeklyUsage";
import { getRedis } from "../lib/redis";

readWeeklyUsage().then(report => console.log(JSON.stringify(report, null, 2)))
  .catch(error => { console.error(error.message); process.exitCode = 1; })
  .finally(() => getRedis()?.disconnect());
