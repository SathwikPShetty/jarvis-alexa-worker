/**
 * Jarvis v2.0 - Google Drive, Docs, Calendar & Gmail Bridge (Google Apps Script Web App)
 *
 * Setup / Updating:
 * 1. Open your project at https://script.google.com
 * 2. Paste this file into Code.gs
 * 3. Ensure Project Settings -> Script Properties has:
 *      GAS_SECRET = <your long random secret>
 * 4. First time: Deploy -> New deployment -> Web app (Execute as: Me, Who has access: Anyone).
 *    When updating: Deploy -> Manage deployments -> Edit (pencil) -> Version: New version -> Deploy.
 * 5. Authorize Drive, Docs, Calendar, and Gmail access when prompted.
 */

const JARVIS_FOLDER_NAME = "Jarvis";
const DEFAULT_PAGES = {
  "About Me": "Name:\nRole / Studies:\nInterests & Goals:\nPreferences for Jarvis:",
  "Schedule": "Weekly Routine:\n- Monday:\n- Tuesday:\n- Wednesday:\n- Thursday:\n- Friday:\n- Weekend:",
  "Tasks": "Active Tasks:\n- [ ] Set up Jarvis Google Drive pages",
  "Contacts": "Saved Email Contacts:\n- Example Friend: friend@example.com",
  "Memory": "Long-Term Memory:\n(Jarvis automatically saves and compacts key context from your conversations here.)",
};

function jsonOut(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(
    ContentService.MimeType.JSON
  );
}

function ensureDefaultPages(folder) {
  const existing = new Set();
  const files = folder.getFilesByType(MimeType.GOOGLE_DOCS);
  while (files.hasNext()) {
    existing.add(files.next().getName().trim().toLowerCase());
  }
  Object.keys(DEFAULT_PAGES).forEach((title) => {
    if (!existing.has(title.toLowerCase())) {
      const doc = DocumentApp.create(title);
      doc.getBody().setText(DEFAULT_PAGES[title]);
      doc.saveAndClose();
      const file = DriveApp.getFileById(doc.getId());
      file.moveTo(folder);
    }
  });
}

function getOrCreateJarvisFolder() {
  const folders = DriveApp.getFoldersByName(JARVIS_FOLDER_NAME);
  if (folders.hasNext()) {
    return folders.next();
  }
  const folder = DriveApp.createFolder(JARVIS_FOLDER_NAME);
  ensureDefaultPages(folder);
  return folder;
}

function findDocInFolder(folder, pageName) {
  const target = String(pageName || "").trim().toLowerCase();
  const files = folder.getFilesByType(MimeType.GOOGLE_DOCS);
  while (files.hasNext()) {
    const f = files.next();
    if (f.getName().trim().toLowerCase() === target) {
      return f;
    }
  }
  return null;
}

function listPages() {
  const folder = getOrCreateJarvisFolder();
  const files = folder.getFilesByType(MimeType.GOOGLE_DOCS);
  const pages = [];
  while (files.hasNext()) {
    const f = files.next();
    pages.push({
      name: f.getName(),
      updatedAt: f.getLastUpdated().toISOString(),
    });
  }
  return { ok: true, folder: JARVIS_FOLDER_NAME, pages };
}

function getPage(pageName) {
  const folder = getOrCreateJarvisFolder();
  const file = findDocInFolder(folder, pageName);
  if (!file) {
    return { ok: false, error: `Page "${pageName}" not found in "${JARVIS_FOLDER_NAME}" folder.` };
  }
  const text = DocumentApp.openById(file.getId()).getBody().getText();
  return {
    ok: true,
    name: file.getName(),
    updatedAt: file.getLastUpdated().toISOString(),
    content: text.slice(0, 6000),
  };
}

function updatePage(pageName, mode, content) {
  const folder = getOrCreateJarvisFolder();
  let file = findDocInFolder(folder, pageName);

  if (!file) {
    const doc = DocumentApp.create(pageName);
    doc.getBody().setText(String(content || ""));
    doc.saveAndClose();
    const newFile = DriveApp.getFileById(doc.getId());
    newFile.moveTo(folder);
    return { ok: true, name: pageName, created: true };
  }

  const doc = DocumentApp.openById(file.getId());
  const body = doc.getBody();
  if (mode === "replace") {
    body.setText(String(content || ""));
  } else {
    body.appendParagraph(String(content || ""));
  }
  doc.saveAndClose();
  return { ok: true, name: file.getName(), mode: mode || "append" };
}

function searchDrive(query) {
  const q = String(query || "").replace(/'/g, "\\'").trim();
  if (!q) return { ok: false, error: "Empty search query." };

  const files = DriveApp.searchFiles(`title contains '${q}' and trashed = false`);
  const results = [];
  let count = 0;
  while (files.hasNext() && count < 6) {
    const f = files.next();
    const item = {
      name: f.getName(),
      mimeType: f.getMimeType(),
      updatedAt: f.getLastUpdated().toISOString(),
    };
    if (f.getMimeType() === MimeType.GOOGLE_DOCS) {
      try {
        item.snippet = DocumentApp.openById(f.getId()).getBody().getText().slice(0, 600);
      } catch (e) {}
    }
    results.push(item);
    count++;
  }
  return { ok: true, count: results.length, results };
}

function getCalendarEvents(daysAhead, startDateIso) {
  const cal = CalendarApp.getDefaultCalendar();
  const start = startDateIso ? new Date(startDateIso) : new Date();
  if (!startDateIso) {
    start.setHours(0, 0, 0, 0);
  }
  const days = Math.min(Math.max(Number(daysAhead) || 1, 1), 14);
  const end = new Date(start.getTime() + days * 24 * 60 * 60 * 1000);

  const tz = cal.getTimeZone() || Session.getScriptTimeZone() || "Asia/Kolkata";
  const events = cal.getEvents(start, end).slice(0, 15).map((ev) => ({
    title: ev.getTitle(),
    allDay: ev.isAllDayEvent(),
    start: Utilities.formatDate(ev.getStartTime(), tz, "EEE yyyy-MM-dd HH:mm"),
    end: Utilities.formatDate(ev.getEndTime(), tz, "HH:mm"),
    location: ev.getLocation() || "",
  }));

  return { ok: true, timeZone: tz, count: events.length, events };
}

function createCalendarEvent(title, startIso, endIso, description) {
  const cal = CalendarApp.getDefaultCalendar();
  const start = new Date(startIso);
  const end = endIso ? new Date(endIso) : new Date(start.getTime() + 60 * 60 * 1000);
  if (isNaN(start.getTime()) || isNaN(end.getTime())) {
    return { ok: false, error: "Invalid start or end date format." };
  }
  const ev = cal.createEvent(String(title), start, end, {
    description: String(description || "Created by Jarvis"),
  });
  return { ok: true, id: ev.getId(), title: ev.getTitle() };
}

function lookupContactEmail(nameQuery) {
  const q = String(nameQuery || "").trim().toLowerCase();
  if (!q) return { ok: false, error: "Empty contact name." };

  const matches = [];
  const folder = getOrCreateJarvisFolder();
  const contactsFile = findDocInFolder(folder, "Contacts");
  if (contactsFile) {
    const lines = DocumentApp.openById(contactsFile.getId()).getBody().getText().split(/\r?\n/);
    lines.forEach((line) => {
      if (line.toLowerCase().includes(q)) {
        const emailMatch = line.match(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i);
        if (emailMatch) {
          matches.push({ source: "Contacts page", line: line.trim(), email: emailMatch[0] });
        }
      }
    });
  }

  try {
    const threads = GmailApp.search(q, 0, 5);
    const seen = new Set(matches.map((m) => m.email.toLowerCase()));
    threads.forEach((t) => {
      const msgs = t.getMessages();
      if (msgs.length > 0) {
        const headerStr = `${msgs[0].getFrom()} ${msgs[0].getTo()}`;
        const found = headerStr.match(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi) || [];
        found.forEach((addr) => {
          const lower = addr.toLowerCase();
          if (!seen.has(lower) && (lower.includes(q.split(/\s+/)[0]) || headerStr.toLowerCase().includes(q))) {
            seen.add(lower);
            matches.push({ source: "Recent Gmail", email: addr });
          }
        });
      }
    });
  } catch (e) {}

  return { ok: true, count: matches.length, matches: matches.slice(0, 5) };
}

function sendEmail(to, subject, body) {
  const recipient = String(to || "").trim();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(recipient)) {
    return { ok: false, error: `Invalid email address: "${recipient}"` };
  }
  const cleanSubject = String(subject || "Message from Jarvis").trim();
  const cleanBody = String(body || "").trim();
  if (!cleanBody) {
    return { ok: false, error: "Email body cannot be empty." };
  }
  GmailApp.sendEmail(recipient, cleanSubject, cleanBody);
  return { ok: true, to: recipient, subject: cleanSubject };
}

function getSnapshot() {
  const folder = getOrCreateJarvisFolder();
  ensureDefaultPages(folder);
  const pages = {};
  const pageUpdatedAt = {};
  const files = folder.getFilesByType(MimeType.GOOGLE_DOCS);
  const pageNames = [];
  while (files.hasNext()) {
    const f = files.next();
    const name = f.getName();
    pageNames.push(name);
    if (["about me", "schedule", "tasks", "contacts", "memory"].includes(name.toLowerCase())) {
      pages[name] = DocumentApp.openById(f.getId()).getBody().getText().slice(0, 2500);
      pageUpdatedAt[name] = f.getLastUpdated().toISOString();
    }
  }
  const calendar = getCalendarEvents(2);
  return {
    ok: true,
    syncedAt: new Date().toISOString(),
    availablePages: pageNames,
    pages,
    pageUpdatedAt,
    upcomingEvents: calendar.events,
  };
}

function completeTask(taskQuery) {
  const q = String(taskQuery || "").trim().toLowerCase();
  if (!q) return { ok: false, error: "Specify which task to mark as done." };

  const folder = getOrCreateJarvisFolder();
  const file = findDocInFolder(folder, "Tasks");
  if (!file) {
    return { ok: false, error: "Tasks page not found in Jarvis folder." };
  }

  const doc = DocumentApp.openById(file.getId());
  const paragraphs = doc.getBody().getParagraphs();
  const words = q.split(/\s+/).filter((w) => w.length > 1);

  for (let i = 0; i < paragraphs.length; i++) {
    const p = paragraphs[i];
    const text = p.getText();
    const trimmed = text.trim();
    if (!trimmed || /^active tasks:?$/i.test(trimmed) || /^-?\s*\[x\]/i.test(trimmed)) {
      continue;
    }

    const lower = trimmed.toLowerCase();
    const matched = lower.includes(q) || (words.length > 0 && words.every((w) => lower.includes(w)));
    if (matched) {
      const cleanLabel = trimmed.replace(/^[-*•]\s*(\[\s*\]\s*)?/, "").trim();
      p.setText(`- [x] ${cleanLabel}`);
      doc.saveAndClose();
      return { ok: true, completed: cleanLabel };
    }
  }

  return { ok: false, error: `Could not find an open task matching "${taskQuery}".` };
}

function authorizeGmail() {
  Logger.log("Remaining daily email quota: " + MailApp.getRemainingDailyQuota());
  Logger.log("Unread inbox count: " + GmailApp.getInboxUnreadCount());
}

function doPost(e) {
  try {
    const expectedSecret = PropertiesService.getScriptProperties().getProperty("GAS_SECRET");
    const body = JSON.parse((e && e.postData && e.postData.contents) || "{}");

    if (!expectedSecret || body.secret !== expectedSecret) {
      return jsonOut({ ok: false, error: "Unauthorized" });
    }

    switch (body.action) {
      case "list_pages":
        return jsonOut(listPages());
      case "get_page":
        return jsonOut(getPage(body.name));
      case "update_page":
        return jsonOut(updatePage(body.name, body.mode, body.content));
      case "complete_task":
        return jsonOut(completeTask(body.query));
      case "search_drive":
        return jsonOut(searchDrive(body.query));
      case "get_calendar_events":
        return jsonOut(getCalendarEvents(body.days, body.startDate));
      case "create_calendar_event":
        return jsonOut(
          createCalendarEvent(body.title, body.start, body.end, body.description)
        );
      case "lookup_contact_email":
        return jsonOut(lookupContactEmail(body.query));
      case "send_email":
        return jsonOut(sendEmail(body.to, body.subject, body.body));
      case "get_snapshot":
        return jsonOut(getSnapshot());
      default:
        return jsonOut({ ok: false, error: `Unknown action: ${body.action}` });
    }
  } catch (err) {
    return jsonOut({ ok: false, error: String(err) });
  }
}
