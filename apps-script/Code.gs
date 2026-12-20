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
      "trackSectionView"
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
        return getAnalyticsData();
      case "getMessages":
        return getMessagesData();
      case "trackPageView":
      case "trackUniqueVisitor":
      case "trackTimeSpent":
      case "trackOutbound":
      case "trackSectionView":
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

    const ss = getOrCreateSheet("MESSAGES_SHEET_ID", "Portfolio Messages");
    let sheet = ss.getSheetByName("Messages");

    if (!sheet) {
      sheet = ss.insertSheet("Messages");
      sheet.appendRow(["Timestamp", "Name", "Email", "Message", "Status"]);
    }

    const submittedAt = new Date();
    const timestamp = submittedAt.toISOString();
    const formattedDate = Utilities.formatDate(
      submittedAt,
      Session.getScriptTimeZone(),
      "d MMM yyyy, HH:mm z"
    );

    sheet.appendRow([timestamp, name, email, message, "pending"]);
    console.log("Message saved:", timestamp);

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

    let notificationAccepted = false;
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

    let confirmationAccepted = false;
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
    console.error("saveContactMessage error:", error);
    return output({
      success: false,
      saved: false,
      message: "Unable to save the message."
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
  try {
    const ss = getOrCreateSheet("ANALYTICS_SHEET_ID", "Portfolio Analytics");
    let sheet = ss.getSheetByName("Analytics");

    if (!sheet) {
      sheet = ss.insertSheet("Analytics");
      sheet.appendRow([
        "Timestamp", "Action", "Visitor ID", "Page", "Device",
        "Browser", "Referrer", "Screen", "Time", "Section", "URL", "Language"
      ]);
      console.log("Created new Analytics sheet");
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
      data.language || ""
    ]);

    if (data.action === "trackPageView") {
      updateDailyStats(ss, data);
    }

    return output("Success");
  } catch (error) {
    console.error("handleAnalyticsTracking error:", error);
    return output("Error: " + error.toString());
  }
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

function getAnalyticsData() {
  try {
    const ss = getOrCreateSheet("ANALYTICS_SHEET_ID", "Portfolio Analytics");
    const daily = ss.getSheetByName("Daily");

    if (!daily) {
      console.log("No Daily sheet found");
      return output({
        totalVisitors: 0,
        totalPageViews: 0,
        todayVisitors: 0,
        yesterdayVisitors: 0,
        dailyVisits: [],
        topPages: [],
        devices: { mobile: 0, desktop: 0, tablet: 0 }
      }, "json");
    }

    const data = daily.getDataRange().getValues();
    let totalVisitors = 0;
    let totalViews = 0;
    let todayVisitors = 0;
    let yesterdayVisitors = 0;
    const dailyVisits = [];
    const today = new Date().toDateString();
    const yesterday = new Date(Date.now() - 86400000).toDateString();

    for (let i = 1; i < data.length; i++) {
      const visitors = data[i][1] || 0;
      const views = data[i][2] || 0;
      const date = data[i][0];
      totalVisitors += visitors;
      totalViews += views;

      if (date === today) todayVisitors = visitors;
      if (date === yesterday) yesterdayVisitors = visitors;
      dailyVisits.push({ date: date, count: visitors });
    }

    const analytics = ss.getSheetByName("Analytics");
    const devices = { mobile: 0, desktop: 0, tablet: 0 };
    if (analytics) {
      const analyticsData = analytics.getDataRange().getValues();
      for (let i = 1; i < analyticsData.length; i++) {
        const device = analyticsData[i][4];
        if (device === "mobile") devices.mobile++;
        else if (device === "desktop") devices.desktop++;
        else if (device === "tablet") devices.tablet++;
      }
    }

    return output({
      totalVisitors: totalVisitors,
      totalPageViews: totalViews,
      todayVisitors: todayVisitors,
      yesterdayVisitors: yesterdayVisitors,
      dailyVisits: dailyVisits.slice(-14),
      topPages: [],
      devices: devices
    }, "json");
  } catch (error) {
    console.error("getAnalyticsData error:", error);
    return output({ error: error.toString() }, "json");
  }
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
    "Browser", "Referrer", "Screen", "Time", "Section", "URL", "Language"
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
