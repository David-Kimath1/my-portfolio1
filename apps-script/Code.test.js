const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const { test } = require("node:test");

const source = fs.readFileSync(`${__dirname}/Code.gs`, "utf8");

function loadAppsScript() {
    const sandbox = {
        console,
        PropertiesService: {
            getScriptProperties: () => ({
                getProperty: (name) => name === "ANALYTICS_ADMIN_TOKEN" ? "a".repeat(64) : null
            })
        },
        ContentService: {
            MimeType: { JSON: "application/json", TEXT: "text/plain" },
            createTextOutput: (text) => ({
                text,
                setMimeType(mimeType) {
                    this.mimeType = mimeType;
                    return this;
                }
            })
        }
    };
    vm.runInNewContext(source, sandbox);
    return sandbox;
}

test("Apps Script GET never returns analytics or contact messages", () => {
    const appsScript = loadAppsScript();

    const response = appsScript.doGet({ parameter: { action: "getAnalytics" } });

    assert.deepEqual(JSON.parse(response.text), { error: "GET requests are not supported." });
});

test("Apps Script rejects protected POST actions without the server token", () => {
    const appsScript = loadAppsScript();

    const response = appsScript.doPost({
        parameter: {},
        postData: {
            type: "application/json",
            contents: JSON.stringify({ action: "getAnalytics" })
        }
    });

    assert.deepEqual(JSON.parse(response.text), { error: "Unauthorized." });
});

test("Apps Script rejects a mismatched server token", () => {
    const appsScript = loadAppsScript();

    const response = appsScript.doPost({
        parameter: {},
        postData: {
            type: "application/json",
            contents: JSON.stringify({ action: "delete", adminToken: "wrong" })
        }
    });

    assert.deepEqual(JSON.parse(response.text), { error: "Unauthorized." });
});
