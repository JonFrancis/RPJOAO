const labels = {
  planned: "Planejado",
  active: "Em andamento",
  internal_review: "Revisão interna",
  user_review: "Aguardando João",
  blocked: "Bloqueado",
  done: "Concluído",
};
const lanes = [
  "planned",
  "active",
  "internal_review",
  "user_review",
  "blocked",
  "done",
];
const names = {
  planned: "Próximas",
  active: "Em andamento",
  internal_review: "Revisão interna",
  user_review: "Aguardando João",
  blocked: "Bloqueado",
  done: "Concluído",
};
let data = null,
  query = "";
const q = (s) => document.querySelector(s);
function el(tag, cls, text) {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text !== undefined) n.textContent = text;
  return n;
}
function tag(status, text) {
  return el(
    "span",
    "tag " + (status ? "status-" + status : ""),
    text || labels[status] || "Planejado",
  );
}
function matches(items) {
  const s = query.trim().toLocaleLowerCase("pt-BR");
  return !s
    ? items
    : items.filter((x) =>
        [x.title, x.description, x.category, x.owner, x.next]
          .join(" ")
          .toLocaleLowerCase("pt-BR")
          .includes(s),
      );
}
function card(item) {
  const c = el("article", "card"),
    row = el("div", "tags");
  row.append(tag(item.status), tag("", item.category));
  c.append(
    row,
    el("h4", "", item.title),
    el("p", "", item.description),
    el("p", "review", item.reviewBy),
    el("p", "owner", "Responsável: " + item.owner + " · " + item.phase),
    el("p", "next", "Próximo passo: " + item.next),
  );
  return c;
}
function renderBoard(items) {
  const root = q("#board");
  root.replaceChildren();
  const found = matches(items);
  for (const status of lanes) {
    const group = found.filter((x) => x.status === status);
    if (status === "blocked" && !group.length) continue;
    const lane = el("section", "lane");
    lane.setAttribute("aria-label", names[status]);
    const head = el("div", "lane-head");
    head.append(
      el("h3", "", names[status]),
      el("span", "count", String(group.length)),
    );
    lane.append(head);
    if (group.length) group.forEach((x) => lane.append(card(x)));
    else lane.append(el("p", "empty", "Sem tarefas nesta etapa."));
    root.append(lane);
  }
  if (!found.length)
    root.append(el("p", "empty", "Nenhuma tarefa corresponde ao filtro."));
}
function renderIdeas(items) {
  const root = q("#ideas");
  root.replaceChildren();
  const list = matches(items.filter((x) => x.phase === "Depois do MVP"));
  if (!list.length)
    root.append(el("p", "muted", "Ainda não há itens nesta fase."));
  for (const x of list) {
    const c = el("article", "idea"),
      row = el("div", "tags");
    row.append(tag("", x.category), tag(x.status));
    c.append(
      row,
      el("h3", "", x.title),
      el("p", "", x.description),
      el("p", "next", "Próximo passo: " + x.next),
    );
    root.append(c);
  }
}
function renderActivity(entries) {
  const root = q("#activity");
  root.replaceChildren();
  for (const x of entries || []) {
    const e = el("article", "event"),
      d = new Date(x.at);
    e.append(
      el("h3", "", x.title),
      el("p", "", x.detail),
      el(
        "time",
        "",
        Number.isNaN(d.getTime())
          ? ""
          : new Intl.DateTimeFormat("pt-BR", {
              dateStyle: "medium",
              timeStyle: "short",
            }).format(d),
      ),
    );
    root.append(e);
  }
  if (!entries || !entries.length)
    root.append(el("p", "muted", "Ainda não há atividades."));
}
function renderFocus(items) {
  const root = q("#focus");
  root.replaceChildren();
  const order = [
    "blocked",
    "active",
    "internal_review",
    "user_review",
    "planned",
    "done",
  ];
  const focus = items.find((x) => order.includes(x.status));
  const next = items.find(
    (x) =>
      x.id !== (focus && focus.id) &&
      ["active", "internal_review", "user_review", "planned"].includes(
        x.status,
      ),
  );
  const a = el("article", ""),
    b = el("article", "");
  a.append(
    el("p", "eyebrow", "FOCO AGORA"),
    el("h2", "", focus ? focus.title : "Nenhuma tarefa"),
    el("p", "", focus ? focus.description : "Adicione tarefas ao roadmap."),
  );
  if (focus) a.append(el("p", "next", "Próximo passo: " + focus.next));
  b.append(
    el("p", "eyebrow", "PRÓXIMO NA FILA"),
    el("h2", "", next ? next.title : "Validar a entrega"),
    el("p", "", next ? next.next : "O quadro mostra as próximas tarefas."),
  );
  root.append(a, b);
}
function render(d) {
  data = d;
  const items = Array.isArray(d.items) ? d.items : [];
  q("#m-active").textContent = items.filter(
    (x) => x.status === "active",
  ).length;
  q("#m-internal").textContent = items.filter(
    (x) => x.status === "internal_review",
  ).length;
  q("#m-user").textContent = items.filter(
    (x) => x.status === "user_review",
  ).length;
  q("#m-done").textContent = items.filter((x) => x.status === "done").length;
  renderFocus(items);
  renderBoard(items);
  renderIdeas(items);
  renderActivity(d.activity);
  const t = new Date(d.updatedAt);
  q("#updated").textContent = Number.isNaN(t.getTime())
    ? "Atualizado no último deploy"
    : "Atualizado " +
      new Intl.DateTimeFormat("pt-BR", {
        dateStyle: "medium",
        timeStyle: "short",
      }).format(t);
  q("#error").hidden = true;
}
function view(name) {
  for (const b of document.querySelectorAll('[role="tab"]')) {
    const yes = b.dataset.view === name;
    b.setAttribute("aria-selected", String(yes));
    b.tabIndex = yes ? 0 : -1;
  }
  for (const nameKey of ["board", "ideas", "activity"])
    q("#" + nameKey + "-panel").hidden = nameKey !== name;
}
for (const b of document.querySelectorAll('[role="tab"]')) {
  b.addEventListener("click", () => view(b.dataset.view));
  b.addEventListener("keydown", (e) => {
    if (!["ArrowLeft", "ArrowRight"].includes(e.key)) return;
    const all = [...document.querySelectorAll('[role="tab"]')],
      i = all.indexOf(b),
      n = all[(i + (e.key === "ArrowRight" ? 1 : all.length - 1)) % all.length];
    n.focus();
    view(n.dataset.view);
  });
}
q("#search").addEventListener("input", (e) => {
  query = e.target.value;
  if (data) {
    renderBoard(data.items || []);
    renderIdeas(data.items || []);
  }
});
async function refresh() {
  try {
    const r = await fetch("./roadmap.json?ts=" + Date.now(), {
      cache: "no-store",
    });
    if (!r.ok) throw new Error("HTTP " + r.status);
    render(await r.json());
  } catch (_) {
    q("#error").textContent =
      "Não foi possível carregar o status. O site tentará novamente.";
    q("#error").hidden = false;
  }
}
refresh();
window.setInterval(refresh, 10000);
