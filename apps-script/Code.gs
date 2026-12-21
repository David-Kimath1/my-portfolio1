// Portfolio message manager and analytics web app.
// Copy this complete file into the existing Apps Script project.

function doPost(e) {
  try {
    if (!e) {
      console.error("No event object received");
      return output("Error: No request data received");
    }

    if (!e.postData) {
      console.error("No postData in request");
      return output("Error: Invalid request format");
    }

    let data;
    const contentType = (e.postData.type || "").toLowerCase();
    const rawData = e.postData.contents || "";

    console.log("Content-Type:", contentType);
    console.log("Raw data length:", rawData.length);

    if (contentType.includes("application/json") || rawData.trim().startsWith("{")) {
      try {
        data = JSON.parse(rawData);
      } catch (jsonError) {
        console.error("JSON parse error:", jsonError);
        return output("Error: Invalid JSON data");
      }
    } else if (e.parameter && Object.keys(e.parameter).length > 0) {
      data = e.parameter;
    } else {
      try {
        data = Object.fromEntries(new URLSearchParams(rawData));
      } catch (parseError) {
        console.error("Form data parse error:", parseError);
        return output("Error: Could not parse form data");
      }
    }

    if (!data || Object.keys(data).length === 0) {
      console.error("Empty data received");
      return output("Error: No data received");
    }

    console.log("Received action:", data.action);

    const protectedActions = new Set([
      "saveMessage",
      "sendReply",
      "delete",
      "getAnalytics",
      "getMessages",
      "trackPageView",
      "trackUniqueVisitor",
      "trackTimeSpent",
      "trackOutbound",
      "trackSectionView",
      "trackCvClick",
      "trackContactSubmission",
      "getDashboardPasskeys",
      "saveDashboardPasskey",
      "deleteDashboardPasskey",
      "createDashboardChallenge",
      "consumeDashboardChallenge",
      "recordDashboardRecoveryAttempt",
      "clearSelectedData"
    ]);
    if (!protectedActions.has(data.action)) {
      return output({ error: "Unknown action." }, "json");
    }
    if (!isAuthorizedAdmin(data.adminToken)) {
      return output({ error: "Unauthorized." }, "json");
    }

    switch (data.action) {
      case "saveMessage":
        return saveContactMessage(data);
      case "sendReply":
        return handleSendReply(data);
      case "delete":
        return handleDeleteMessage(data);
      case "getAnalytics":
        return getAnalyticsData(data);
      case "getDashboardPasskeys":
        return getDashboardPasskeys();
      case "saveDashboardPasskey":
        return saveDashboardPasskey(data);
      case "deleteDashboardPasskey":
        return deleteDashboardPasskey(data);
      case "createDashboardChallenge":
        return createDashboardChallenge(data);
      case "consumeDashboardChallenge":
        return consumeDashboardChallenge(data);
      case "recordDashboardRecoveryAttempt":
        return recordDashboardRecoveryAttempt(data);
      case "clearSelectedData":
        return clearSelectedData(data);
      case "getMessages":
        return getMessagesData();
      case "trackPageView":
      case "trackUniqueVisitor":
      case "trackTimeSpent":
      case "trackOutbound":
      case "trackSectionView":
      case "trackCvClick":
      case "trackContactSubmission":
        return handleAnalyticsTracking(data);
      default:
        console.log("Unknown action:", data.action);
        return output("Unknown action: " + (data.action || "none"));
    }
  } catch (error) {
    console.error("doPost error:", error);
    return output("Error: " + error.toString());
  }
}

function doGet(e) {
  return output({ error: "GET requests are not supported." }, "json");
}

function isAuthorizedAdmin(token) {
  const expected = PropertiesService.getScriptProperties().getProperty("ANALYTICS_ADMIN_TOKEN") || "";
  const provided = typeof token === "string" ? token : "";
  if (expected.length < 32 || expected.length !== provided.length) return false;

  let difference = 0;
  for (let i = 0; i < expected.length; i++) {
    difference |= expected.charCodeAt(i) ^ provided.charCodeAt(i);
  }
  return difference === 0;
}

function output(data, type = "text") {
  const outputData = typeof data === "string" ? data : JSON.stringify(data);
  return ContentService
    .createTextOutput(outputData)
    .setMimeType(type === "json" ? ContentService.MimeType.JSON : ContentService.MimeType.TEXT);
}

function getDashboardPasskeys() {
  try {
    const stored = PropertiesService.getScriptProperties().getProperty("ANALYTICS_DASHBOARD_PASSKEYS") || "[]";
    const passkeys = JSON.parse(stored);
    if (!Array.isArray(passkeys)) throw new Error("Stored dashboard passkeys are invalid.");
    return output({ passkeys: passkeys }, "json");
  } catch (error) {
    console.error("getDashboardPasskeys error:", error);
    return output({ error: "Dashboard passkeys could not be read." }, "json");
  }
}

function saveDashboardPasskey(data) {
  let passkey;
  try {
    passkey = JSON.parse(data.passkey || "");
  } catch (error) {
    return output({ error: "Invalid dashboard passkey data." }, "json");
  }
  if (!isValidDashboardPasskey(passkey)) {
    return output({ error: "Invalid dashboard passkey data." }, "json");
  }

  const lock = LockService.getScriptLock();
  let locked = false;
  try {
    lock.waitLock(5000);
    locked = true;
    const properties = PropertiesService.getScriptProperties();
    const stored = properties.getProperty("ANALYTICS_DASHBOARD_PASSKEYS") || "[]";
    const passkeys = JSON.parse(stored);
    if (!Array.isArray(passkeys)) throw new Error("Stored dashboard passkeys are invalid.");
    const existingIndex = passkeys.findIndex(function (item) { return item.id === passkey.id; });
    if (existingIndex < 0 && passkeys.length >= 10) {
      return output({ error: "The dashboard already has the maximum number of passkeys." }, "json");
    }

    const savedPasskey = {
      id: passkey.id,
      publicKey: passkey.publicKey,
      counter: passkey.counter,
      transports: passkey.transports,
      label: passkey.label,
      createdAt: existingIndex < 0 ? new Date().toISOString() : passkeys[existingIndex].createdAt
    };
    if (existingIndex < 0) passkeys.push(savedPasskey);
    else passkeys[existingIndex] = savedPasskey;

    const serialized = JSON.stringify(passkeys);
    if (serialized.length > 8000) {
      return output({ error: "Dashboard passkey storage is full." }, "json");
    }
    properties.setProperty("ANALYTICS_DASHBOARD_PASSKEYS", serialized);
    return output({ success: true }, "json");
  } catch (error) {
    console.error("saveDashboardPasskey error:", error);
    return output({ error: "Dashboard passkey could not be saved." }, "json");
  } finally {
    if (locked) lock.releaseLock();
  }
}

function deleteDashboardPasskey(data) {
  if (typeof data.id !== "string" || !/^[A-Za-z0-9_-]{20,1024}$/.test(data.id)) {
    return output({ error: "Invalid dashboard passkey ID." }, "json");
  }

  const lock = LockService.getScriptLock();
  let locked = false;
  try {
    lock.waitLock(5000);
    locked = true;
    const properties = PropertiesService.getScriptProperties();
    const stored = properties.getProperty("ANALYTICS_DASHBOARD_PASSKEYS") || "[]";
    const passkeys = JSON.parse(stored);
    if (!Array.isArray(passkeys)) throw new Error("Stored dashboard passkeys are invalid.");
    const updated = passkeys.filter(function (item) { return item.id !== data.id; });
    if (updated.length === passkeys.length) {
      return output({ error: "Dashboard passkey was not found." }, "json");
    }
    properties.setProperty("ANALYTICS_DASHBOARD_PASSKEYS", JSON.stringify(updated));
    return output({ success: true }, "json");
  } catch (error) {
    console.error("deleteDashboardPasskey error:", error);
    return output({ error: "Dashboard passkey could not be deleted." }, "json");
  } finally {
    if (locked) lock.releaseLock();
  }
}

function createDashboardChallenge(data) {
  if (
    typeof data.challengeId !== "string" ||
    !/^[A-Za-z0-9_-]{20,80}$/.test(data.challengeId) ||
    typeof data.challenge !== "string" ||
    !/^[A-Za-z0-9_-]{20,200}$/.test(data.challenge) ||
    !["authentication", "registration"].includes(data.purpose)
  ) {
    return output({ error: "Invalid dashboard authentication challenge." }, "json");
  }

  const prefix = "ANALYTICS_AUTH_CHALLENGE_";
  const lock = LockService.getScriptLock();
  let locked = false;
  try {
    lock.waitLock(5000);
    locked = true;
    const properties = PropertiesService.getScriptProperties();
    const allProperties = properties.getProperties();
    const activeKeys = [];
    Object.keys(allProperties).forEach(function (key) {
      if (!key.startsWith(prefix)) return;
      let challenge;
      try {
        challenge = JSON.parse(allProperties[key]);
      } catch (error) {
        properties.deleteProperty(key);
        return;
      }
      if (!challenge.createdAt || Date.now() - challenge.createdAt > 5 * 60 * 1000) {
        properties.deleteProperty(key);
        return;
      }
      activeKeys.push(key);
    });
    if (activeKeys.length >= 50) {
      return output({ error: "Too many pending dashboard sign-ins. Try again shortly." }, "json");
    }

    properties.setProperty(prefix + data.challengeId, JSON.stringify({
      challenge: data.challenge,
      purpose: data.purpose,
      createdAt: Date.now()
    }));
    return output({ success: true }, "json");
  } catch (error) {
    console.error("createDashboardChallenge error:", error);
    return output({ error: "Dashboard authentication could not be started." }, "json");
  } finally {
    if (locked) lock.releaseLock();
  }
}

function consumeDashboardChallenge(data) {
  if (
    typeof data.challengeId !== "string" ||
    !/^[A-Za-z0-9_-]{20,80}$/.test(data.challengeId) ||
    !["authentication", "registration"].includes(data.purpose)
  ) {
    return output({ error: "Invalid dashboard authentication challenge." }, "json");
  }

  const lock = LockService.getScriptLock();
  let locked = false;
  try {
    lock.waitLock(5000);
    locked = true;
    const properties = PropertiesService.getScriptProperties();
    const key = "ANALYTICS_AUTH_CHALLENGE_" + data.challengeId;
    const stored = properties.getProperty(key);
    properties.deleteProperty(key);
    if (!stored) return output({ error: "Dashboard authentication challenge expired." }, "json");

    const challenge = JSON.parse(stored);
    if (
      challenge.purpose !== data.purpose ||
      !challenge.createdAt ||
      Date.now() - challenge.createdAt > 5 * 60 * 1000
    ) {
      return output({ error: "Dashboard authentication challenge expired." }, "json");
    }
    return output({ challenge: challenge.challenge }, "json");
  } catch (error) {
    console.error("consumeDashboardChallenge error:", error);
    return output({ error: "Dashboard authentication challenge could not be checked." }, "json");
  } finally {
    if (locked) lock.releaseLock();
  }
}

function recordDashboardRecoveryAttempt(data) {
  if (data.success !== true && data.success !== false && data.success !== "true" && data.success !== "false") {
    return output({ error: "Invalid recovery attempt." }, "json");
  }

  const lock = LockService.getScriptLock();
  let locked = false;
  try {
    lock.waitLock(5000);
    locked = true;
    const properties = PropertiesService.getScriptProperties();
    const key = "ANALYTICS_DASHBOARD_RECOVERY_FAILURES";
    const stored = properties.getProperty(key);
    const state = stored ? JSON.parse(stored) : null;
    const now = Date.now();
    const windowMs = 15 * 60 * 1000;
    const stillInWindow = state && now - state.windowStartedAt < windowMs;
    if (stillInWindow && state.count >= 5) {
      return output({
        locked: true,
        retryAfter: Math.ceil((windowMs - (now - state.windowStartedAt)) / 1000)
      }, "json");
    }

    if (data.success === true || data.success === "true") {
      properties.deleteProperty(key);
      return output({ locked: false }, "json");
    }

    const count = stillInWindow ? state.count + 1 : 1;
    properties.setProperty(key, JSON.stringify({
      count: count,
      windowStartedAt: stillInWindow ? state.windowStartedAt : now
    }));
    return output({
      locked: count >= 5,
      retryAfter: count >= 5 ? Math.ceil(windowMs / 1000) : 0
    }, "json");
  } catch (error) {
    console.error("recordDashboardRecoveryAttempt error:", error);
    return output({ error: "Recovery sign-in could not be checked." }, "json");
  } finally {
    if (locked) lock.releaseLock();
  }
}

function isValidDashboardPasskey(passkey) {
  const allowedTransports = new Set(["ble", "cable", "hybrid", "internal", "nfc", "smart-card", "usb"]);
  return Boolean(
    passkey &&
    typeof passkey.id === "string" &&
    /^[A-Za-z0-9_-]{20,1024}$/.test(passkey.id) &&
    typeof passkey.publicKey === "string" &&
    /^[A-Za-z0-9_-]{20,4096}$/.test(passkey.publicKey) &&
    Number.isSafeInteger(passkey.counter) &&
    passkey.counter >= 0 &&
    Array.isArray(passkey.transports) &&
    passkey.transports.length <= 8 &&
    passkey.transports.every(function (transport) { return allowedTransports.has(transport); }) &&
    typeof passkey.label === "string" &&
    passkey.label.length <= 80
  );
}

function getSpreadsheet(key) {
  const id = PropertiesService.getScriptProperties().getProperty(key);
  if (!id) {
    throw new Error(`No spreadsheet ID found for key: ${key}`);
  }
  return SpreadsheetApp.openById(id);
}

function getOrCreateSheet(key, name) {
  let id = PropertiesService.getScriptProperties().getProperty(key);

  if (!id) {
    const ss = SpreadsheetApp.create(name);
    id = ss.getId();
    PropertiesService.getScriptProperties().setProperty(key, id);
    console.log(`Created new spreadsheet: ${name} with ID: ${id}`);
    return ss;
  }

  try {
    return SpreadsheetApp.openById(id);
  } catch (error) {
    console.log(`Spreadsheet not found, creating new one: ${name}`);
    const ss = SpreadsheetApp.create(name);
    PropertiesService.getScriptProperties().setProperty(key, ss.getId());
    return ss;
  }
}

function saveContactMessage(data) {
  let failureStage = "OPEN_SPREADSHEET";
  let messageSaved = false;
  let notificationAccepted = false;
  let confirmationAccepted = false;
  try {
    const name = typeof data.name === "string" ? data.name.trim() : "";
    const email = typeof data.email === "string" ? data.email.trim() : "";
    const message = typeof data.message === "string" ? data.message.trim() : "";

    if (!name || !email || !message) {
      return output({ success: false, saved: false, message: "Missing required fields." }, "json");
    }

    if (
      name.length > 100 ||
      email.length > 254 ||
      message.length > 5000 ||
      !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)
    ) {
      return output({ success: false, saved: false, message: "Invalid form information." }, "json");
    }

    failureStage = "OPEN_MESSAGES_SHEET";
    const ss = getOrCreateSheet("MESSAGES_SHEET_ID", "Portfolio Messages");
    let sheet = ss.getSheetByName("Messages");

    if (!sheet) {
      sheet = ss.insertSheet("Messages");
      sheet.appendRow(["Timestamp", "Name", "Email", "Message", "Status"]);
    }

    failureStage = "PREPARE_MESSAGE";
    const submittedAt = new Date();
    const timestamp = submittedAt.toISOString();
    const formattedDate = Utilities.formatDate(
      submittedAt,
      Session.getScriptTimeZone(),
      "d MMM yyyy, HH:mm z"
    );

    failureStage = "WRITE_MESSAGE_ROW";
    sheet.appendRow([timestamp, name, email, message, "pending"]);
    messageSaved = true;
    console.log("Message saved:", timestamp);

    failureStage = "PREPARE_NOTIFICATION";
    const safeSubjectName = name.replace(/[\r\n]/g, " ");
    const escapedName = escapeHtml(name);
    const escapedEmail = escapeHtml(email);
    const escapedMessage = escapeHtml(message);
    const escapedDate = escapeHtml(formattedDate);
    const ownerHtml = buildEmailLayout(
      "New portfolio message",
      "A message has been received. Kindly respond at your earliest convenience.",
      `<table role="presentation" style="width:100%;border-collapse:collapse;margin:20px 0">
        <tr><td style="padding:10px 0;color:#64748b;width:110px">Name</td><td style="padding:10px 0;color:#0f172a">${escapedName}</td></tr>
        <tr><td style="padding:10px 0;color:#64748b">Email</td><td style="padding:10px 0"><a style="color:#1673d1" href="mailto:${escapedEmail}">${escapedEmail}</a></td></tr>
        <tr><td style="padding:10px 0;color:#64748b">Received</td><td style="padding:10px 0;color:#0f172a">${escapedDate}</td></tr>
      </table>
      <div style="border-top:1px solid #e2e8f0;padding-top:18px">
        <p style="margin:0 0 8px;color:#64748b;font-size:13px">Message</p>
        <div style="color:#0f172a;line-height:1.6;white-space:pre-wrap;overflow-wrap:anywhere">${escapedMessage}</div>
      </div>`,
      "Portfolio contact notification"
    );

    try {
      MailApp.sendEmail({
        to: "mubichidavidkimathi@gmail.com",
        replyTo: email,
        subject: "New Portfolio Message - " + safeSubjectName,
        body:
          "A message has been received through your portfolio.\n\n" +
          "Name: " + name + "\n" +
          "Email: " + email + "\n" +
          "Received: " + formattedDate + "\n\n" +
          "Message:\n" + message + "\n\n" +
          "You can reply directly to this email to contact the sender.",
        htmlBody: ownerHtml
      });
      notificationAccepted = true;
      console.log("MailApp accepted the portfolio notification.");
    } catch (emailError) {
      console.error("Portfolio notification email failed:", emailError);
    }

    try {
      MailApp.sendEmail({
        to: email,
        replyTo: "mubichidavidkimathi@gmail.com",
        name: "David Kimathi Mubichi",
        subject: "Thank You for contacting David Mubichi",
        body:
          "Hello " + name + ",\n\n" +
          "Thanks for reaching out through my portfolio. I received your message and will reply as soon as I can.\n\n" +
          "This confirms that your message was received through David Mubichi's website.\n\n" +
          "David Kimathi Mubichi"
      });
      confirmationAccepted = true;
      console.log("MailApp accepted the sender confirmation.");
    } catch (emailError) {
      console.error("Sender confirmation email failed:", emailError);
    }

    return output({
      success: true,
      saved: true,
      notificationAccepted: notificationAccepted,
      confirmationAccepted: confirmationAccepted
    }, "json");
  } catch (error) {
    console.error("saveContactMessage error at " + failureStage + ":", error);
    if (messageSaved) {
      return output({
        success: true,
        saved: true,
        notificationAccepted: notificationAccepted,
        confirmationAccepted: confirmationAccepted,
        warning: "The message was saved, but email handling did not complete."
      }, "json");
    }

    const code = "CONTACT_" + failureStage;
    return output({
      success: false,
      saved: false,
      code: code,
      message: "The message was not saved. Reference: " + code + "."
    }, "json");
  }
}

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, function (character) {
    return {
      "&": "&amp;",
      "<": "&lt;",
      ">": "&gt;",
      "\"": "&quot;",
      "'": "&#39;"
    }[character];
  });
}

function buildEmailLayout(title, intro, content, preheader) {
  return `<!doctype html>
  <html>
    <body style="margin:0;padding:24px;background:#f1f5f9;font-family:Arial,Helvetica,sans-serif;color:#0f172a">
      <div style="display:none;max-height:0;overflow:hidden;opacity:0">${escapeHtml(preheader)}</div>
      <table role="presentation" style="width:100%;max-width:680px;margin:0 auto;border-collapse:collapse;background:#ffffff">
        <tr><td style="padding:24px 28px 14px;font-size:20px;font-weight:700;color:#12345a">${escapeHtml(title)}</td></tr>
        <tr><td style="padding:0 28px 18px;font-size:14px;line-height:1.6;color:#334155">${intro}</td></tr>
        <tr><td style="padding:0 28px 26px">${content}</td></tr>
        <tr><td style="padding:16px 28px;background:#f3f4f6;color:#64748b;font-size:12px">Sent from David Kimathi Mubichi's website</td></tr>
      </table>
    </body>
  </html>`;
}

function getMessagesData() {
  try {
    const sheetId = PropertiesService.getScriptProperties().getProperty("MESSAGES_SHEET_ID");
    if (!sheetId) {
      console.log("No MESSAGES_SHEET_ID found, returning empty array");
      return output([], "json");
    }

    const ss = SpreadsheetApp.openById(sheetId);
    const sheet = ss.getSheetByName("Messages");
    if (!sheet) {
      console.log("No Messages sheet found, returning empty array");
      return output([], "json");
    }

    const data = sheet.getDataRange().getValues();
    if (data.length <= 1) {
      console.log("No messages found");
      return output([], "json");
    }

    const messages = [];
    for (let i = 1; i < data.length; i++) {
      if (data[i][0] && data[i][1]) {
        messages.push({
          timestamp: data[i][0],
          name: data[i][1] || "",
          email: data[i][2] || "",
          message: data[i][3] || "",
          status: data[i][4] || "pending",
          date: data[i][0]
        });
      }
    }

    console.log("Loaded", messages.length, "messages");
    return output(messages, "json");
  } catch (error) {
    console.error("getMessagesData error:", error);
    return output([], "json");
  }
}

function handleSendReply(data) {
  try {
    if (!data.timestamp) {
      return output("Error: No timestamp provided");
    }
    const result = updateMessageStatus(data.timestamp, "replied");
    console.log("Reply sent, status updated for:", data.timestamp);
    return result;
  } catch (error) {
    console.error("handleSendReply error:", error);
    return output("Error: " + error.toString());
  }
}

function handleDeleteMessage(data) {
  try {
    console.log("Delete request received for timestamp:", data.timestamp);
    if (!data.timestamp) {
      console.error("No timestamp provided for deletion");
      return output("Error: No timestamp provided");
    }

    const ss = getSpreadsheet("MESSAGES_SHEET_ID");
    const sheet = ss.getSheetByName("Messages");
    if (!sheet) {
      console.error("Messages sheet not found");
      return output("Error: Messages sheet not found");
    }

    const dataRows = sheet.getDataRange().getValues();
    let rowDeleted = false;
    for (let i = 1; i < dataRows.length; i++) {
      if (String(dataRows[i][0]) === String(data.timestamp)) {
        sheet.deleteRow(i + 1);
        rowDeleted = true;
        break;
      }
    }

    if (!rowDeleted) {
      console.log("Message not found with timestamp:", data.timestamp);
      return output("Error: Message not found");
    }

    console.log("Delete successful");
    return output("Success");
  } catch (error) {
    console.error("handleDeleteMessage error:", error);
    return output("Error: " + error.toString());
  }
}

function updateMessageStatus(timestamp, status) {
  try {
    const ss = getSpreadsheet("MESSAGES_SHEET_ID");
    const sheet = ss.getSheetByName("Messages");
    const data = sheet.getDataRange().getValues();
    let updated = false;

    for (let i = 1; i < data.length; i++) {
      if (String(data[i][0]) === String(timestamp)) {
        sheet.getRange(i + 1, 5).setValue(status);
        console.log(`Updated message ${timestamp} to status: ${status}`);
        updated = true;
        break;
      }
    }

    if (!updated) {
      console.log("Message not found for status update:", timestamp);
    }
    return output("Success");
  } catch (error) {
    console.error("updateMessageStatus error:", error);
    return output("Error: " + error.toString());
  }
}

function handleAnalyticsTracking(data) {
  const lock = LockService.getScriptLock();
  let locked = false;
  try {
    lock.waitLock(5000);
    locked = true;
    const ss = getOrCreateSheet("ANALYTICS_SHEET_ID", "Portfolio Analytics");
    let sheet = ss.getSheetByName("Analytics");

    if (!sheet) {
      sheet = ss.insertSheet("Analytics");
      sheet.appendRow([
        "Timestamp", "Action", "Visitor ID", "Page", "Device",
        "Browser", "Referrer", "Screen", "Time", "Section", "URL", "Language",
        "New Session"
      ]);
      console.log("Created new Analytics sheet");
    } else if (sheet.getLastColumn() < 13) {
      sheet.getRange(1, 13).setValue("New Session");
    }

    sheet.appendRow([
      new Date().toISOString(),
      data.action || "pageView",
      data.visitorId || "",
      data.page || "",
      data.deviceType || "",
      data.browser || "",
      data.referrer || "",
      data.screenWidth ? `${data.screenWidth}x${data.screenHeight}` : "",
      data.timeSpentSeconds || "",
      data.section || "",
      data.url || "",
      data.language || "",
      data.isNewSession === true || data.isNewSession === "true"
    ]);

    if (data.action === "trackPageView") {
      updateDailyStats(ss, data);
    }

    return output("Success");
  } catch (error) {
    console.error("handleAnalyticsTracking error:", error);
    return output("Error: " + error.toString());
  } finally {
    if (locked) lock.releaseLock();
  }
}

function resetAnalyticsData() {
  const lock = LockService.getScriptLock();
  let locked = false;
  try {
    lock.waitLock(30000);
    locked = true;

    const spreadsheetId = PropertiesService.getScriptProperties().getProperty("ANALYTICS_SHEET_ID");
    if (!spreadsheetId) throw new Error("ANALYTICS_SHEET_ID is not configured; no data was cleared.");

    const spreadsheet = SpreadsheetApp.openById(spreadsheetId);
    const analyticsSheet = spreadsheet.getSheetByName("Analytics");
    if (!analyticsSheet) throw new Error("Analytics sheet was not found; no data was cleared.");

    const clearedRows = clearAnalyticsSheets(spreadsheet, analyticsSheet);
    console.log("Analytics data reset. Cleared data rows:", JSON.stringify(clearedRows));
    return clearedRows;
  } catch (error) {
    console.error("resetAnalyticsData failed:", error);
    throw error;
  } finally {
    if (locked) lock.releaseLock();
  }
}

function clearSelectedData(data) {
  const isFlag = function (value) {
    return value === true || value === false || value === "true" || value === "false";
  };
  if (!isFlag(data.clearAnalytics) || !isFlag(data.clearMessages)) {
    return output({ error: "Invalid clear selection." }, "json");
  }

  const clearAnalytics = data.clearAnalytics === true || data.clearAnalytics === "true";
  const clearMessages = data.clearMessages === true || data.clearMessages === "true";
  if (!clearAnalytics && !clearMessages) {
    return output({ error: "Choose at least one data category." }, "json");
  }

  const lock = LockService.getScriptLock();
  let locked = false;
  try {
    lock.waitLock(30000);
    locked = true;

    const properties = PropertiesService.getScriptProperties();
    let analyticsSpreadsheet = null;
    let analyticsSheet = null;
    let messagesSheet = null;
    if (clearAnalytics) {
      const analyticsId = properties.getProperty("ANALYTICS_SHEET_ID");
      if (!analyticsId) throw new Error("ANALYTICS_SHEET_ID is not configured.");
      analyticsSpreadsheet = SpreadsheetApp.openById(analyticsId);
      analyticsSheet = analyticsSpreadsheet.getSheetByName("Analytics");
      if (!analyticsSheet) throw new Error("Analytics sheet was not found.");
    }
    if (clearMessages) {
      const messagesId = properties.getProperty("MESSAGES_SHEET_ID");
      if (!messagesId) throw new Error("MESSAGES_SHEET_ID is not configured.");
      const messagesSpreadsheet = SpreadsheetApp.openById(messagesId);
      messagesSheet = messagesSpreadsheet.getSheetByName("Messages");
      if (!messagesSheet) throw new Error("Messages sheet was not found.");
    }

    const cleared = {};
    if (clearAnalytics) {
      cleared.analytics = clearAnalyticsSheets(analyticsSpreadsheet, analyticsSheet);
    }
    if (clearMessages) {
      cleared.messages = clearRowsPreservingHeader(messagesSheet);
    }

    console.log("Selected data reset. Cleared rows:", JSON.stringify(cleared));
    return output({ success: true, cleared: cleared }, "json");
  } catch (error) {
    console.error("clearSelectedData failed:", error);
    return output({
      error: "Selected data could not be cleared completely. Some selected rows may already have been removed."
    }, "json");
  } finally {
    if (locked) lock.releaseLock();
  }
}

function clearAnalyticsSheets(spreadsheet, analyticsSheet) {
  return {
    Analytics: clearRowsPreservingHeader(analyticsSheet),
    Daily: clearRowsPreservingHeader(spreadsheet.getSheetByName("Daily"))
  };
}

function clearRowsPreservingHeader(sheet) {
  if (!sheet) return 0;
  const lastRow = sheet.getLastRow();
  const lastColumn = sheet.getLastColumn();
  const clearedRows = Math.max(0, lastRow - 1);
  if (clearedRows > 0 && lastColumn > 0) {
    sheet.getRange(2, 1, clearedRows, lastColumn).clearContent();
  }
  return clearedRows;
}

function updateDailyStats(ss, data) {
  try {
    let sheet = ss.getSheetByName("Daily");
    if (!sheet) {
      sheet = ss.insertSheet("Daily");
      sheet.appendRow(["Date", "Visitors", "Views"]);
      console.log("Created new Daily sheet");
    }

    const today = new Date().toDateString();
    const dataRows = sheet.getDataRange().getValues();
    let found = false;

    for (let i = 1; i < dataRows.length; i++) {
      if (dataRows[i][0] === today) {
        const currentViews = dataRows[i][2] || 0;
        sheet.getRange(i + 1, 3).setValue(currentViews + 1);

        const isNewSession = data.isNewSession === true || data.isNewSession === "true";
        if (isNewSession) {
          const currentVisitors = dataRows[i][1] || 0;
          sheet.getRange(i + 1, 2).setValue(currentVisitors + 1);
        }
        found = true;
        break;
      }
    }

    if (!found) {
      const isNewSession = data.isNewSession === true || data.isNewSession === "true";
      sheet.appendRow([today, isNewSession ? 1 : 0, 1]);
    }
  } catch (error) {
    console.error("updateDailyStats error:", error);
  }
}

function getAnalyticsData(request) {
  try {
    const ss = getOrCreateSheet("ANALYTICS_SHEET_ID", "Portfolio Analytics");
    const daily = ss.getSheetByName("Daily");
    const timeZone = Session.getScriptTimeZone();
    const today = Utilities.formatDate(new Date(), timeZone, "yyyy-MM-dd");
    const defaultFrom = Utilities.formatDate(new Date(Date.now() - 29 * 86400000), timeZone, "yyyy-MM-dd");
    const from = isValidAnalyticsDate(request?.from) ? request.from : defaultFrom;
    const to = isValidAnalyticsDate(request?.to) ? request.to : today;
    const rangeDays = (Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86400000 + 1;
    if (from > to || rangeDays > 366) {
      return output({ error: "Invalid analytics date range." }, "json");
    }

    const dailyVisitsByDate = {};
    const dailyAggregateDates = new Set();
    if (daily) {
      const dailyData = daily.getDataRange().getValues();
      for (let i = 1; i < dailyData.length; i++) {
        const date = analyticsDateKey(dailyData[i][0]);
        if (!date || date < from || date > to) continue;
        dailyAggregateDates.add(date);
        dailyVisitsByDate[date] = {
          date: date,
          sessions: Number(dailyData[i][1]) || 0,
          pageViews: Number(dailyData[i][2]) || 0,
          cvClicks: 0,
          contactSubmissions: 0
        };
      }
    }

    const ensureDailyVisit = function (date) {
      if (!dailyVisitsByDate[date]) {
        dailyVisitsByDate[date] = {
          date: date,
          sessions: 0,
          pageViews: 0,
          cvClicks: 0,
          contactSubmissions: 0
        };
      }
      return dailyVisitsByDate[date];
    };

    const pageViews = new Map();
    const analytics = ss.getSheetByName("Analytics");
    const uniqueVisitors = new Set();
    const cvVisitors = new Set();
    const contactVisitors = new Set();
    const devices = {};
    const browsers = {};
    const referrers = {};
    const outboundLinks = {};
    const cvLinks = {};
    const sections = {};
    let cvClicks = 0;
    let contactSubmissions = 0;
    let totalTimeSpent = 0;
    let timeSpentEvents = 0;

    if (analytics) {
      const analyticsData = analytics.getDataRange().getValues();
      for (let i = 1; i < analyticsData.length; i++) {
        const row = analyticsData[i];
        const date = analyticsDateKey(row[0]);
        if (!date || date < from || date > to) continue;

        const action = row[1];
        const visitorId = String(row[2] || "");
        const page = String(row[3] || "").split("#")[0];
        if (action === "trackPageView") {
          uniqueVisitors.add(visitorId);
          pageViews.set(page, (pageViews.get(page) || 0) + 1);
          incrementCount(devices, row[4]);
          incrementCount(browsers, row[5]);
          incrementCount(referrers, row[6] || "direct");

          const dailyVisit = ensureDailyVisit(date);
          if (!dailyAggregateDates.has(date)) {
            dailyVisit.pageViews++;
            if (row[12] === true || row[12] === "true") dailyVisit.sessions++;
          }
        } else if (action === "trackCvClick") {
          cvClicks++;
          cvVisitors.add(visitorId);
          ensureDailyVisit(date).cvClicks++;
          incrementCount(cvLinks, row[10] || "CV");
        } else if (action === "trackContactSubmission") {
          contactSubmissions++;
          contactVisitors.add(visitorId);
          ensureDailyVisit(date).contactSubmissions++;
        } else if (action === "trackOutbound") {
          incrementCount(outboundLinks, row[10]);
        } else if (action === "trackSectionView") {
          incrementCount(sections, row[9]);
        } else if (action === "trackTimeSpent") {
          const seconds = Number(row[8]);
          if (seconds > 0) {
            totalTimeSpent += seconds;
            timeSpentEvents++;
          }
        }
      }
    }

    const dailyVisits = [];
    for (let timestamp = Date.parse(`${from}T00:00:00Z`); timestamp <= Date.parse(`${to}T00:00:00Z`); timestamp += 86400000) {
      const date = Utilities.formatDate(new Date(timestamp), "UTC", "yyyy-MM-dd");
      dailyVisits.push(dailyVisitsByDate[date] || {
        date: date,
        sessions: 0,
        pageViews: 0,
        cvClicks: 0,
        contactSubmissions: 0
      });
    }
    const sumDaily = function (property) {
      return dailyVisits.reduce(function (total, item) { return total + item[property]; }, 0);
    };

    return output({
      from: from,
      to: to,
      summary: {
        sessions: sumDaily("sessions"),
        pageViews: sumDaily("pageViews"),
        uniqueVisitors: uniqueVisitors.size,
        cvClicks: cvClicks,
        cvUniqueVisitors: cvVisitors.size,
        contactSubmissions: contactSubmissions,
        contactUniqueVisitors: contactVisitors.size,
        averageTimeSpentSeconds: timeSpentEvents ? Math.round(totalTimeSpent / timeSpentEvents) : 0
      },
      dailyVisits: dailyVisits,
      devices: sortedAnalyticsCounts(devices),
      browsers: sortedAnalyticsCounts(browsers),
      referrers: sortedAnalyticsCounts(referrers),
      topPages: sortedAnalyticsCounts(Object.fromEntries(pageViews)),
      cvLinks: sortedAnalyticsCounts(cvLinks),
      outboundLinks: sortedAnalyticsCounts(outboundLinks),
      sections: sortedAnalyticsCounts(sections)
    }, "json");
  } catch (error) {
    console.error("getAnalyticsData error:", error);
    return output({ error: error.toString() }, "json");
  }
}

function isValidAnalyticsDate(value) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) &&
    Utilities.formatDate(date, "UTC", "yyyy-MM-dd") === value;
}

function analyticsDateKey(value) {
  if (!value) return "";
  if (!(value instanceof Date)) {
    const legacyDate = /^(?:[A-Za-z]{3}\s+)?([A-Za-z]{3})\s+(\d{1,2})\s+(\d{4})$/.exec(String(value).trim());
    if (legacyDate) {
      const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
      const month = months.indexOf(legacyDate[1]);
      if (month < 0) return "";
      const dateKey = `${legacyDate[3]}-${String(month + 1).padStart(2, "0")}-${legacyDate[2].padStart(2, "0")}`;
      const parsed = new Date(`${dateKey}T00:00:00Z`);
      return !Number.isNaN(parsed.getTime()) &&
        Utilities.formatDate(parsed, "UTC", "yyyy-MM-dd") === dateKey ? dateKey : "";
    }
  }
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  return Utilities.formatDate(date, Session.getScriptTimeZone(), "yyyy-MM-dd");
}

function incrementCount(counts, key) {
  if (!key) return;
  counts[key] = (counts[key] || 0) + 1;
}

function sortedAnalyticsCounts(counts) {
  return Object.entries(counts)
    .map(function (entry) { return { label: entry[0], count: entry[1] }; })
    .sort(function (left, right) { return right.count - left.count; });
}

function setupSpreadsheets() {
  console.log("Starting setup...");

  const messagesSS = SpreadsheetApp.create("Portfolio Messages");
  const messagesSheet = messagesSS.insertSheet("Messages");
  messagesSheet.appendRow(["Timestamp", "Name", "Email", "Message", "Status"]);
  PropertiesService.getScriptProperties().setProperty("MESSAGES_SHEET_ID", messagesSS.getId());
  console.log("Messages Sheet created. ID:", messagesSS.getId());

  const analyticsSS = SpreadsheetApp.create("Portfolio Analytics");
  const analyticsSheet = analyticsSS.insertSheet("Analytics");
  analyticsSheet.appendRow([
    "Timestamp", "Action", "Visitor ID", "Page", "Device",
    "Browser", "Referrer", "Screen", "Time", "Section", "URL", "Language",
    "New Session"
  ]);
  const dailySheet = analyticsSS.insertSheet("Daily");
  dailySheet.appendRow(["Date", "Visitors", "Views"]);
  PropertiesService.getScriptProperties().setProperty("ANALYTICS_SHEET_ID", analyticsSS.getId());

  console.log("Setup complete. Spreadsheets are ready.");
}

function authorizeEmailSending() {
  const remaining = MailApp.getRemainingDailyQuota();
  console.log("Email sending authorization checked. Remaining quota:", remaining);
}

function testContactForm() {
  const testData = {
    action: "saveMessage",
    name: "Test User",
    email: "test@example.com",
    message: "This is a test message",
    timestamp: new Date().toISOString()
  };

  const result = saveContactMessage(testData);
  console.log("Test result:", result);
}

function testGetMessages() {
  const result = getMessagesData();
  console.log(result);
}

function testDelete() {
  const messages = getMessagesData();
  console.log("Current messages:", messages);

  if (messages && messages.length > 0) {
    console.log("First message timestamp:", messages[0].timestamp);
  }
}
