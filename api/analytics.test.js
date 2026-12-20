const assert = require("node:assert/strict");
const { afterEach, test } = require("node:test");
const analyticsHandler = require("./analytics.js");

const originalAppsScriptUrl = process.env.APPS_SCRIPT_URL;
const originalAdminToken = process.env.ANALYTICS_ADMIN_TOKEN;
const originalFetch = global.fetch;
const testAdminToken = "b".repeat(64);

function createResponse() {
    return {
        statusCode: 0,
        headers: {},
        body: "",
        setHeader(name, value) {
            this.headers[name] = value;
        },
        end(body) {
            this.body = body;
        }
    };
}

function configure() {
    process.env.APPS_SCRIPT_URL = "https://script.google.com/macros/s/test-deployment/exec";
    process.env.ANALYTICS_ADMIN_TOKEN = testAdminToken;
}

afterEach(() => {
    if (originalAppsScriptUrl === undefined) delete process.env.APPS_SCRIPT_URL;
    else process.env.APPS_SCRIPT_URL = originalAppsScriptUrl;
    if (originalAdminToken === undefined) delete process.env.ANALYTICS_ADMIN_TOKEN;
    else process.env.ANALYTICS_ADMIN_TOKEN = originalAdminToken;
    global.fetch = originalFetch;
});

test("rejects methods other than POST", async () => {
    const response = createResponse();

    await analyticsHandler({ method: "GET" }, response);

    assert.equal(response.statusCode, 405);
    assert.equal(response.headers.Allow, "POST");
});

test("validates and forwards an allowlisted event with the private token", async () => {
    configure();
    let forwardedBody;
    global.fetch = async (_url, options) => {
        forwardedBody = new URLSearchParams(options.body);
        return { ok: true, text: async () => "Success" };
    };
    const response = createResponse();

    await analyticsHandler({
        method: "POST",
        body: JSON.stringify({
            action: "trackOutbound",
            visitorId: "vis_12345_abcd",
            page: "/",
            url: "https://github.com/David-Kimath1?private=ignored#section",
            message: "untrusted extra data"
        })
    }, response);

    assert.equal(response.statusCode, 202);
    assert.equal(forwardedBody.get("action"), "trackOutbound");
    assert.equal(forwardedBody.get("url"), "https://github.com/David-Kimath1");
    assert.equal(forwardedBody.get("adminToken"), testAdminToken);
    assert.equal(forwardedBody.has("message"), false);
    assert.deepEqual(JSON.parse(response.body), { accepted: true });
});

test("rejects invalid event shapes without forwarding them", async () => {
    configure();
    global.fetch = async () => {
        throw new Error("Invalid events must not reach Apps Script");
    };
    const response = createResponse();

    await analyticsHandler({
        method: "POST",
        body: { action: "getAnalytics", visitorId: "vis_12345_abcd", page: "/" }
    }, response);

    assert.equal(response.statusCode, 400);
});

test("accepts private-safe CV and successful-contact events", async () => {
    configure();
    const forwarded = [];
    global.fetch = async (_url, options) => {
        forwarded.push(new URLSearchParams(options.body));
        return { ok: true, text: async () => "Success" };
    };

    for (const action of ["trackCvClick", "trackContactSubmission"]) {
        const response = createResponse();
        await analyticsHandler({
            method: "POST",
            body: {
                action,
                visitorId: "vis_12345_abcd",
                page: "/",
                ...(action === "trackCvClick" ? { url: "https://portfolio.example/cv.pdf?download=1" } : {})
            }
        }, response);
        assert.equal(response.statusCode, 202);
    }

    assert.equal(forwarded[0].get("action"), "trackCvClick");
    assert.equal(forwarded[0].get("url"), "https://portfolio.example/cv.pdf");
    assert.equal(forwarded[1].get("action"), "trackContactSubmission");
    assert.equal(forwarded[1].has("email"), false);
    assert.equal(forwarded[1].has("message"), false);
});

test("fails closed when server credentials are missing", async () => {
    process.env.APPS_SCRIPT_URL = "https://script.google.com/macros/s/test-deployment/exec";
    delete process.env.ANALYTICS_ADMIN_TOKEN;
    const response = createResponse();

    await analyticsHandler({
        method: "POST",
        body: { action: "trackPageView", visitorId: "vis_12345_abcd", page: "/" }
    }, response);

    assert.equal(response.statusCode, 500);
});
