// Railway infrastructure as code for the hosted instance (replaced railway.json, which Railway
// no longer reads after 2027-01-01). Self-hosting elsewhere? Ignore this folder; see AGENTS.md.
//
// The volume holds the SQLite database. Never remove it from this file: `railway config apply`
// treats an omitted volume as a delete. Variables (PUBLIC_BASE_URL, RAILWAY_RUN_UID) are set in
// Railway, not here.
import { defineRailway, github, project, service, volume } from "railway/iac";

export default defineRailway(() => {
  const webVolume = volume("web-volume", {
    alerts: { usage: { "100": {}, "80": {}, "95": {} } },
    allowOnlineResize: true,
    region: "sfo",
    sizeMB: 5000,
  });
  const web = service("web", {
    source: github("jacknotjohn/pdmcp", { branch: "main", checkSuites: false }),
    build: { buildEnvironment: "V3", builder: "DOCKERFILE", dockerfilePath: "Dockerfile" },
    healthcheck: "/health",
    healthcheckTimeout: 30,
    replicas: { "sfo": 1 },
    volumeMounts: { "/data": webVolume },
  });

  // The Railway project keeps its pre-rename name.
  return project("productprioritization", {
    variables: { managed: false },
    resources: [web, webVolume],
  });
});
