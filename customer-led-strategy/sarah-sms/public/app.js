const app = document.querySelector("#app");
let board = null;
let selectedId = "SA-10421";
let draft = "";
let notice = "Pick a visit, or jump the clock to send Margaret Chen's queued confirmation.";

function el(tag, attrs, children) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(attrs || {})) {
    if (value == null || value === false) continue;
    if (key === "class") node.className = value;
    else if (key === "text") node.textContent = value;
    else if (key.startsWith("on") && typeof value === "function") node.addEventListener(key.slice(2).toLowerCase(), value);
    else node.setAttribute(key, value);
  }
  for (const child of [].concat(children || [])) {
    if (child == null || child === false) continue;
    node.append(child.nodeType ? child : document.createTextNode(String(child)));
  }
  return node;
}

async function getState() {
  const response = await fetch("/api/state");
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || "The demo could not load.");
  return data;
}

async function post(path, body) {
  const response = await fetch(path, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body ?? {}),
  });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || "The demo could not complete that action.");
  return data;
}

function toneForStatus(status) {
  if (status === "completed") return "complete";
  if (status === "confirmed") return "confirmed";
  if (status === "reschedule_requested") return "reschedule";
  if (status === "in_progress") return "progress";
  if (status === "missed") return "missed";
  if (status === "cancelled") return "cancelled";
  return "scheduled";
}

function chip(label, tone) {
  return el("span", { class: "chip", "data-tone": tone, text: label });
}

function selectedVisit() {
  return board.appointments.find((visit) => visit.id === selectedId) || board.appointments[0];
}

function threadItems(visit) {
  const items = [
    ...board.messages
      .filter((message) => message.appointmentId === visit.id)
      .map((message) => ({ kind: "sms", at: message.sentAt || message.sendAt, message })),
    ...board.replies
      .filter((reply) => reply.appointmentId === visit.id)
      .map((reply) => ({ kind: "reply", at: reply.at, reply })),
  ];
  items.sort((left, right) => {
    const delta = new Date(left.at) - new Date(right.at);
    if (delta !== 0) return delta;
    if (left.kind === right.kind) return 0;
    return left.kind === "reply" ? -1 : 1;
  });
  return items;
}

function render() {
  const visit = selectedVisit();
  selectedId = visit.id;
  const tasks = board.tasks.filter((task) => task.appointmentId === visit.id);
  const waiting = visit.awaitingReply === "confirmation"
    ? "Waiting for YES to confirm or NO to reschedule."
    : visit.awaitingReply === "rebook"
      ? "Waiting for YES to arrange a new time, or NO to leave it."
      : "No reply is expected until a confirmation or missed-visit text is open.";

  const jump = board.nextSend
    ? `Send ${board.nextSend.templateName} to ${board.nextSend.clientName}`
    : "No confirmation queued";

  app.replaceChildren(
    el("header", { class: "top" }, el("div", { class: "top-row" }, [
      el("div", { class: "brand" }, [
        el("span", { class: "mark", "aria-hidden": "true", text: "S" }),
        el("div", {}, [
          el("p", { class: "eyebrow", text: "Care Hub · Service Cloud and Field Service" }),
          el("h1", { text: "Sarah" }),
        ]),
      ]),
      el("div", { class: "clock" }, [
        el("span", { text: "Demo clock · Adelaide" }),
        el("time", { datetime: board.now, text: board.nowLabel }),
        el("span", { class: "meta", text: `${board.recordedCount} recorded · ${board.tasks.length} scheduler task${board.tasks.length === 1 ? "" : "s"}` }),
      ]),
    ])),
    el("main", { class: "page" }, [
      el("p", { class: "lede", text: board.rule.summary }),
      el("div", { class: "notice", tabindex: "-1", "data-notice": "true", role: "status", text: notice }),
      el("div", { class: "toolbar" }, [
        el("button", {
          class: "btn primary",
          type: "button",
          disabled: !board.nextSend,
          onClick: () => run(() => post("/api/jump")),
          text: jump,
        }),
        el("button", {
          class: "btn",
          type: "button",
          onClick: () => run(() => post("/api/reset")),
          text: "Reset demo",
        }),
      ]),
      board.nextSend ? el("p", { class: "quiet", text: `Queued for ${board.nextSend.label}. Nothing leaves this machine.` }) : null,
      el("section", { class: "rules", "aria-label": "48-hour rule" }, [
        ruleCard("More than 48 hours", "Send a booking text now. Queue the YES/NO confirmation for 48 hours before the start."),
        ruleCard("2 to 48 hours", "Send a shorter-lead confirmation now. Do not also send the booking text."),
        ruleCard("Under 2 hours", "Skip the confirmation. There is not enough time for a useful YES/NO reply."),
        ruleCard("No SMS opt-in", "Skip the confirmation, and refuse manual texts, even if the visit is weeks away."),
      ]),
      el("ol", { class: "steps" }, [
        el("li", { text: "Margaret Chen is more than 48 hours out. Her confirmation is queued, with the send time on the card." }),
        el("li", { text: "David Okonkwo is inside 48 hours, so his shorter-lead confirmation is already in the thread." }),
        el("li", { text: "Helen Brooks starts in under 2 hours, and Chris Walsh has not opted in. Both are skipped, with the reason on the card." }),
        el("li", { text: "Use the purple button to move the demo clock and record the queued confirmation, then reply YES or NO." }),
        el("li", { text: "Tom Nguyen is the missed visit. Aisha Rahman is ready for technician on the way and job complete." }),
      ]),
      el("div", { class: "workspace" }, [
        el("section", { class: "card", "aria-label": "Visits" }, [
          el("h2", { text: "Visits" }),
          el("ul", { class: "visit-list" }, board.appointments.map((item) => el("li", {}, el("button", {
            class: "visit",
            type: "button",
            "aria-pressed": item.id === visit.id ? "true" : "false",
            onClick: () => { selectedId = item.id; render(); },
          }, [
            el("div", { class: "visit-name", text: item.clientName }),
            el("div", { class: "visit-job", text: `${item.jobType} · ${item.windowLabel}` }),
            el("div", { class: "chips" }, [
              chip(board.labels.status[item.status], toneForStatus(item.status)),
              chip(board.labels.decision[item.confirmation.decision], item.confirmation.decision === "sent" ? "sent" : item.confirmation.decision),
            ]),
          ])))),
        ]),
        el("section", { class: "card" }, [
          el("div", { class: "detail-head" }, [
            el("div", {}, [
              el("h2", { text: visit.clientName }),
              el("p", { class: "quiet", text: `${visit.id} · ${visit.mobile}` }),
            ]),
            chip(visit.smsOptIn ? "SMS opted in" : "No SMS opt-in", visit.smsOptIn ? "sent" : "missed"),
          ]),
          el("p", { text: `${visit.jobType} at ${visit.address}` }),
          el("p", { text: visit.windowLabel }),
          el("div", { class: "reason" }, [
            el("strong", { text: `${board.labels.decision[visit.confirmation.decision]} · ${board.labels.reason[visit.confirmation.reason] || visit.confirmation.reason}` }),
            el("p", { text: visit.confirmation.detail }),
            visit.confirmation.decision === "queued"
              ? el("p", { text: `${visit.confirmation.templateId} sends ${visit.confirmation.sendAtLabel}.` })
              : null,
          ]),
          visit.note ? el("p", { class: "quiet", text: visit.note }) : null,
          el("h2", { text: "Client reply" }),
          el("p", { class: "quiet", text: waiting }),
          el("div", { class: "reply-row" }, [
            el("button", { class: "btn primary", type: "button", onClick: () => reply("YES"), text: "Reply YES" }),
            el("button", { class: "btn", type: "button", onClick: () => reply("NO"), text: "Reply NO" }),
          ]),
          el("form", { class: "reply-row", onSubmit: (event) => {
            event.preventDefault();
            reply(new FormData(event.target).get("reply"));
          } }, [
            el("input", {
              type: "text",
              name: "reply",
              value: draft,
              placeholder: "Or type a reply, such as yes please",
              "aria-label": "Client reply",
              onInput: (event) => { draft = event.target.value; },
            }),
            el("button", { class: "btn", type: "submit", text: "Send reply" }),
          ]),
          el("h2", { text: "Send a template" }),
          el("div", { class: "actions" }, board.templates.filter((template) => template.manual).map((template) => el("button", {
            class: "btn",
            type: "button",
            disabled: !visit.smsOptIn || visit.status === "cancelled",
            onClick: () => run(() => post("/api/send", { appointmentId: visit.id, templateId: template.id })),
            text: template.name,
          }))),
          visit.status === "scheduled"
            ? el("button", {
              class: "btn",
              type: "button",
              onClick: () => run(() => post("/api/cancel", { appointmentId: visit.id })),
              text: "Cancel visit",
            })
            : null,
          tasks.length
            ? el("div", {}, [
              el("h2", { text: "Scheduler tasks" }),
              el("ul", { class: "task-list" }, tasks.map((task) => el("li", {}, [
                el("strong", { text: `${task.id} · ${task.createdLabel}` }),
                el("p", { text: task.detail }),
              ]))),
            ])
            : null,
          el("details", { class: "templates" }, [
            el("summary", { text: "Preview every template for this client" }),
            el("ul", { class: "template-list" }, board.templates.map((template) => {
            const preview = visit.previews.find((item) => item.templateId === template.id);
            return el("li", {}, [
              el("div", { class: "template-top" }, [
                el("strong", { text: template.name }),
                el("span", { class: "quiet", text: template.manual ? "Agent can send" : "Sent by the rule" }),
              ]),
              el("p", { class: "quiet", text: template.when }),
              el("p", { class: "raw", text: template.body }),
              el("p", { class: "sms", text: preview.body }),
              el("p", { class: "quiet", text: `${preview.length} characters · ${preview.segments} SMS segment${preview.segments === 1 ? "" : "s"}` }),
              ]);
            })),
          ]),
        ]),
        el("section", { class: "card phone-card" }, [
          el("h2", { text: "Message thread" }),
          el("p", { class: "quiet", text: "Queued texts are dashed. Recorded texts are what the mock sender accepted." }),
          threadItems(visit).length
            ? el("ol", { class: "thread" }, threadItems(visit).map((item) => item.kind === "reply"
              ? el("li", { class: "bubble in" }, [
                el("span", { class: "quiet", text: `Client · ${board.labels.intent[item.reply.intent]} · ${item.reply.atLabel}` }),
                el("p", { text: item.reply.text || "(empty reply)" }),
                el("p", { class: "quiet", text: item.reply.summary }),
              ])
              : el("li", { class: `bubble ${item.message.status === "queued" ? "queued" : item.message.status === "cancelled" ? "in" : "out"}` }, [
                el("span", { class: "quiet", text: item.message.status === "queued"
                  ? `Queued · ${item.message.templateName} · ${item.message.plannedLabel}`
                  : item.message.status === "cancelled"
                    ? `Dropped · ${item.message.templateName}`
                    : `Recorded · ${item.message.templateName} · ${item.message.sentLabel}` }),
                el("p", { text: item.message.body }),
              ])))
            : el("p", { text: "No messages for this visit." }),
        ]),
      ]),
      el("section", { class: "card log-card" }, [
        el("h2", { text: "Mock sender log" }),
        el("p", { class: "quiet", text: "Recorded rows are the provider log. Queued rows have not been sent. Reset clears the log." }),
        el("ul", { class: "log" }, board.messages.map((message) => el("li", {}, [
          el("div", { class: "log-top" }, [
            el("strong", { text: `${message.id} · ${message.templateName}` }),
            el("span", { class: "quiet", text: message.status === "recorded" ? message.sentLabel : message.plannedLabel }),
          ]),
          el("p", { class: "quiet", text: `${message.status} · ${message.clientName} · ${message.to}` }),
          el("p", { class: "sms", text: message.body }),
        ]))),
      ]),
    ]),
  );
}

function ruleCard(title, copy) {
  return el("article", { class: "rule" }, [
    el("strong", { text: title }),
    el("p", { text: copy }),
  ]);
}

async function run(action, options = {}) {
  try {
    const data = await action();
    board = data;
    notice = data.action?.notice || notice;
    if (options.clearDraft && data.action?.ok) draft = "";
    const sentId = data.action?.sentIds?.[0];
    if (sentId) {
      const message = data.messages.find((item) => item.id === sentId);
      if (message) selectedId = message.appointmentId;
    }
    render();
    document.querySelector("[data-notice]")?.focus();
  } catch (error) {
    notice = error.message;
    render();
  }
}

function reply(text) {
  return run(() => post("/api/reply", { appointmentId: selectedId, text }), { clearDraft: true });
}

getState().then((data) => {
  board = data;
  render();
}).catch((error) => {
  app.replaceChildren(el("p", { class: "loading", text: error.message }));
});
