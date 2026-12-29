/* TutorBoard service worker: installable app and class reminders. */

const ICON = "/icons/icon-192.png";

self.addEventListener("install", () => {
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(self.clients.claim());
});

// The app always needs fresh data, so page requests just go to the network.
// This handler is here so the browser sees an installable app.
self.addEventListener("fetch", () => {});

// A reminder arrived from our server. Show it with the class name and time.
self.addEventListener("push", (event) => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch {
    data = {};
  }

  const className = data.title || "TutorBoard";
  let when = "";
  if (data.startsAt) {
    const date = new Date(data.startsAt);
    if (!Number.isNaN(date.getTime())) {
      when = new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit" }).format(date);
    }
  }

  const subject = data.subject ? `${data.subject} · ` : "";
  const body =
    data.role === "tutor"
      ? `${subject}${className}${when ? ` starts at ${when}. ` : " starts soon. "}Tap to open your lobby.`
      : `${subject}${className}${when ? ` starts at ${when}` : " starts soon"} with ${data.tutorName || "your tutor"}. Tap to get ready.`;

  event.waitUntil(
    self.registration.showNotification(`${className} starts soon`, {
      body,
      icon: ICON,
      badge: ICON,
      tag: `tb-reminder-${data.joinCode || "class"}`,
      renotify: true,
      data: { url: data.url || "/" },
    })
  );
});

// Tapping the reminder opens the class lobby (or focuses the open tab).
self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const target = (event.notification.data && event.notification.data.url) || "/";

  event.waitUntil(
    (async () => {
      const windows = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
      for (const client of windows) {
        try {
          const url = new URL(client.url);
          if (url.origin === self.location.origin) {
            await client.focus();
            if (typeof client.navigate === "function") {
              try {
                await client.navigate(target);
              } catch {
                // The page could not move. Focused tab is still useful.
              }
            }
            return;
          }
        } catch {
          // Skip a client that is not a normal page.
        }
      }
      await self.clients.openWindow(target);
    })()
  );
});
