import { App } from "./app.js";
import { config } from "./config.js";

const app = new App();
app.onBudgetReached = () => {
  console.log(`Stopped: CU_BUDGET of ${config.cuBudget.toLocaleString()} reached. Change it in .env.`);
  process.exit(0);
};
await app.start();
console.log(`Price source: ${config.dataSource}`);
console.log("Paper mode: nothing is signed or sent.");
console.log(`CU budget for this run: ${config.cuBudget ? config.cuBudget.toLocaleString() : "off"}`);
console.log(`Health: http://127.0.0.1:${config.port}/health`);

for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.on(signal, () => {
    app.stop();
    process.exit(0);
  });
}
