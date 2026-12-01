import { onRequest } from "firebase-functions/v2/https";
import { createApiApp } from "./api-bundle.mjs";

const app = createApiApp();

export const api = onRequest(
  {
    region: "asia-southeast1",
    memory: "512MiB",
    timeoutSeconds: 60,
    maxInstances: 10,
  },
  app
);
