const fs = require("node:fs");
const path = require("node:path");
const esbuild = require("esbuild");

const dashboardDirectory = path.resolve(__dirname, "..");
const outputDirectory = path.join(dashboardDirectory, "dist");

async function buildDashboard() {
    fs.mkdirSync(outputDirectory, { recursive: true });
    fs.copyFileSync(path.join(dashboardDirectory, "index.html"), path.join(outputDirectory, "index.html"));
    fs.copyFileSync(path.join(dashboardDirectory, "style.css"), path.join(outputDirectory, "style.css"));
    fs.copyFileSync(path.join(dashboardDirectory, "manifest.webmanifest"), path.join(outputDirectory, "manifest.webmanifest"));
    fs.copyFileSync(path.join(dashboardDirectory, "sw.js"), path.join(outputDirectory, "sw.js"));
    fs.cpSync(path.resolve(dashboardDirectory, "..", "icons"), path.join(outputDirectory, "icons"), { recursive: true });
    await esbuild.build({
        entryPoints: [path.join(dashboardDirectory, "dashboard.js")],
        outfile: path.join(outputDirectory, "dashboard.js"),
        bundle: true,
        format: "iife",
        platform: "browser",
        target: ["es2022"],
        minify: true
    });
}

buildDashboard().catch((error) => {
    console.error("Analytics dashboard build failed:", error);
    process.exitCode = 1;
});
