/**
 * Jarvis v2.0 - Google Drive & Calendar Bridge (Google Apps Script Web App)
 *
 * Setup:
 * 1. Create a new project at https://script.google.com
 * 2. Paste this file into Code.gs
 * 3. In Project Settings -> Script Properties, add:
 *      GAS_SECRET = <any long random string you choose>
 * 4. Click Deploy -> New deployment -> Web app:
 *      Execute as: Me
 *      Who has access: Anyone
 * 5. Authorize Drive, Docs, and Calendar access when prompted.
 * 6. Copy the /exec Web App URL and save both GAS_URL and GAS_SECRET in Cloudflare Worker secrets.
 */

const JARVIS_FOLDER_NAME = "Jarvis";
const DEFAULT_PAGES = {
  "About Me": "Name:\nRole / Studies:\nInterests & Goals:\nPreferences for Jarvis:",
  "Schedule": "Weekly Routine:\n- Monday:\n- Tuesday:\n- Wednesday:\n- Thursday:\n- Friday:\n- Weekend:",
  "Tasks": "Active Tasks:\n- [ ] Set up Jarvis Google Drive pages",
};

function jsonOut(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(
    ContentService.MimeType.JSON
  );
}

function getOrCreateJarvisFolder() {
  const folders = DriveApp.getFoldersByName(JARVIS_FOLDER_NAME);
  if (folders.hasNext()) {
    return folders.next();
  }
  const folder = DriveApp.createFolder(JARVIS_FOLDER_NAME);
  Object.keys(DEFAULT_PAGES).forEach((title) => {
    const doc = DocumentApp.create(title);
    doc.getBody().setText(DEFAULT_PAGES[title]);
    doc.saveAndClose();
    const file = DriveApp.getFileById(doc.getId());
    file.moveTo(folder);
  });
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

function getSnapshot() {
  const folder = getOrCreateJarvisFolder();
  const pages = {};
  const files = folder.getFilesByType(MimeType.GOOGLE_DOCS);
  const pageNames = [];
  while (files.hasNext()) {
    const f = files.next();
    const name = f.getName();
    pageNames.push(name);
    if (["about me", "schedule", "tasks"].includes(name.toLowerCase())) {
      pages[name] = DocumentApp.openById(f.getId()).getBody().getText().slice(0, 2500);
    }
  }
  const calendar = getCalendarEvents(2);
  return {
    ok: true,
    syncedAt: new Date().toISOString(),
    availablePages: pageNames,
    pages,
    upcomingEvents: calendar.events,
  };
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
      case "search_drive":
        return jsonOut(searchDrive(body.query));
      case "get_calendar_events":
        return jsonOut(getCalendarEvents(body.days, body.startDate));
      case "create_calendar_event":
        return jsonOut(
          createCalendarEvent(body.title, body.start, body.end, body.description)
        );
      case "get_snapshot":
        return jsonOut(getSnapshot());
      default:
        return jsonOut({ ok: false, error: `Unknown action: ${body.action}` });
    }
  } catch (err) {
    return jsonOut({ ok: false, error: String(err) });
  }
}
