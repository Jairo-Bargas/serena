/* Panel Serena · escáner de tarjetas: escanear = sumar sello */
(() => {
  const root = document.querySelector("[data-scan]");
  if (!root) return;
  const csrf = root.dataset.csrf;
  const api = root.dataset.api;
  const visitApi = (id) => root.dataset.visitApi.replace(/0$/, id);
  const msg = root.querySelector("[data-scan-msg]");
  const sheet = root.querySelector("[data-sheet]");
  const body = root.querySelector("[data-sheet-body]");
  const tpl = (name) => document.querySelector(`[data-tpl-${name}]`).content.cloneNode(true);
  let scanner = null, busy = false, lastToken = null, current = null;

  const post = async (url, data) => {
    const r = await fetch(url, {
      method: "POST", credentials: "same-origin",
      headers: { "Content-Type": "application/json", "X-CSRF": csrf },
      body: JSON.stringify(data),
    });
    let json = null;
    try { json = await r.json(); } catch (_) { /* sesión vencida → HTML */ }
    if (!json) throw new Error("Tu sesión venció. Volvé a ingresar al panel.");
    return { status: r.status, json };
  };

  const tokenFrom = (text) => {
    try {
      const u = new URL(text, location.origin);
      const m = u.pathname.match(/\/tarjeta\/([^/?#]+)/);
      return m ? m[1] : null;
    } catch (_) { return null; }
  };

  const openSheet = (frag) => {
    body.replaceChildren(frag);
    sheet.hidden = false;
    setTimeout(() => sheet.classList.add("is-open"), 20);
  };
  const closeSheet = () => {
    sheet.classList.remove("is-open");
    setTimeout(() => { sheet.hidden = true; body.replaceChildren(); }, 350);
    busy = false; current = null;
    setTimeout(() => { lastToken = null; }, 2500);
    try { scanner?.resume(); } catch (_) {}
    if (!scanner && !document.hidden) start();
  };

  const showResult = (c) => {
    const f = tpl("result");
    const $ = (k) => f.querySelector(`[data-f="${k}"]`);
    $("initial").textContent = c.first_name.charAt(0).toUpperCase();
    $("name").textContent = c.name;
    $("stamp").textContent = c.visit.stamp;
    $("card").href = c.card_url;
    const dots = $("dots");
    for (let n = 1; n <= c.total; n++) {
      const li = document.createElement("li");
      if (n < c.visit.stamp) li.className = "on";
      if (n === c.visit.stamp) li.className = "on new";
      dots.append(li);
    }
    if (c.expired) {
      const x = $("expired");
      x.hidden = false;
      x.textContent = `⚠ Su tarjeta venció el ${c.expires}. Desde "Ver tarjeta" podés extenderla 1 mes o reiniciarla.`;
    }
    if (c.visit.discount) {
      const r = $("reward");
      r.hidden = false;
      r.innerHTML = `<small>Este servicio lleva</small><strong>${c.visit.discount}% OFF</strong>`;
      navigator.vibrate?.([80, 60, 80, 60, 160]);
    } else {
      navigator.vibrate?.(90);
    }
    const left = c.next_reward ? c.next_reward.stamp - c.stamps : null;
    $("next").textContent = c.visit.stamp >= c.total
      ? "¡Completó la tarjeta! Arranca una nueva."
      : left === 1 ? `¡En su próxima visita tiene ${c.next_reward.pct}% OFF!`
      : left ? `Le faltan ${left} para el ${c.next_reward.pct}% OFF.` : "";
    // ojo: guardar las referencias antes de openSheet (después el fragmento queda vacío)
    const date = $("date"), dateMsg = $("date-msg");
    date.value = c.visit.date;
    date.addEventListener("change", async () => {
      if (!date.value) { date.value = c.visit.date; return; }
      dateMsg.textContent = "Guardando fecha…";
      try {
        const { json } = await post(visitApi(c.visit.id), { date: date.value });
        if (!json.ok) throw new Error(json.error);
        c.visit.date = date.value;
        dateMsg.textContent = "✓ Fecha guardada";
      } catch (err) {
        date.value = c.visit.date;
        dateMsg.textContent = err.message || "No se pudo guardar la fecha.";
      }
    });
    const chips = $("chips");
    const label = f.querySelector(".res__label");
    chips.addEventListener("click", async (e) => {
      const b = e.target.closest("[data-service]");
      if (!b || chips.dataset.saving) return;
      chips.dataset.saving = "1";
      chips.querySelectorAll(".chip-s").forEach((x) => x.classList.toggle("is-on", x === b));
      navigator.vibrate?.(30);
      try {
        const { json } = await post(visitApi(c.visit.id), { service: b.dataset.service });
        if (!json.ok) throw new Error();
        label.innerHTML = `<span class="res__saved">✓ Guardado: ${b.dataset.service}</span>`;
        setTimeout(closeSheet, 1100);  // vuelve sola al escáner
      } catch (_) {
        delete chips.dataset.saving;
        label.textContent = "No se pudo guardar el servicio. Tocá de nuevo.";
      }
    });
    openSheet(f);
  };

  const showError = (text) => {
    const f = tpl("error");
    f.querySelector('[data-f="msg"]').textContent = text;
    navigator.vibrate?.([40, 40, 40]);
    openSheet(f);
  };

  const addStamp = async (token, force = false) => {
    busy = true;
    try { scanner?.pause(true); } catch (_) {}
    try {
      const { status, json } = await post(api, { token, force });
      if (status === 409 && json.confirm) {
        const f = tpl("confirm");
        f.querySelector('[data-f="name"]').textContent = json.client.name;
        const m = json.minutes;
        f.querySelector('[data-f="minutes"]').textContent = m < 1 ? "menos de un minuto" : m === 1 ? "1 minuto" : `${m} minutos`;
        current = { token };
        openSheet(f);
      } else if (json.ok) {
        current = json.client;
        showResult(json.client);
      } else {
        showError(json.error || "No se pudo sumar el sello.");
      }
    } catch (err) {
      showError(err.message || "Sin conexión. Probá de nuevo.");
    }
  };

  body.addEventListener("click", async (e) => {
    const act = e.target.closest("[data-act]")?.dataset.act;
    if (!act) return;
    if (act === "again") closeSheet();
    if (act === "force" && current?.token) { const t = current.token; body.replaceChildren(); await addStamp(t, true); }
    if (act === "undo" && current?.visit) {
      if (!confirm(`¿Deshacer el sello ${current.visit.stamp} de ${current.first_name}?`)) return;
      try { await post(visitApi(current.visit.id), { undo: true }); } catch (_) {}
      closeSheet();
      msg.textContent = "Sello deshecho.";
    }
  });

  const onScan = (text) => {
    if (busy) return;
    const token = tokenFrom(text);
    if (!token) { if (lastToken !== text) { lastToken = text; showError("Ese QR no es de una tarjeta del Club Serena."); } return; }
    if (token === lastToken) return;
    lastToken = token;
    addStamp(token);
  };

  // Mensaje con botón para reintentar (en iPhone, tocar un botón ayuda a que la cámara arranque)
  const offer = (text) => {
    root.classList.remove("is-live");
    const b = document.createElement("button");
    b.type = "button";
    b.className = "btn btn--light btn--small scan__retry";
    b.textContent = "Activar cámara";
    b.addEventListener("click", () => start());
    msg.replaceChildren(text, document.createElement("br"), b);
  };

  // iOS corta la cámara cuando la app pasa a segundo plano: al volver hay que apagarla y prenderla de nuevo
  const stop = async () => {
    const s = scanner;
    scanner = null;
    root.classList.remove("is-live");
    if (!s) return;
    try { if (s.isScanning) await s.stop(); } catch (_) {}
    try { s.clear(); } catch (_) {}
  };

  let starting = null;
  const start = () => starting ||= (async () => {
    if (!window.Html5Qrcode) { offer("No se pudo cargar el escáner. Revisá la conexión."); return; }
    await stop();
    msg.textContent = "Activando la cámara…";
    const s = new Html5Qrcode("reader", { verbose: false });
    scanner = s;
    const slow = setTimeout(() => { if (scanner === s && !root.classList.contains("is-live")) offer("La cámara está tardando."); }, 8000);
    try {
      await s.start(
        { facingMode: "environment" },
        { fps: 12, qrbox: (w, h) => { const q = Math.floor(Math.min(w, h) * 0.72); return { width: q, height: q }; }, aspectRatio: 1 },
        onScan, () => {},
      );
      if (scanner !== s) return;
      msg.textContent = "";
      root.classList.add("is-live");
      if (busy) { try { s.pause(true); } catch (_) {} }
    } catch (err) {
      if (scanner === s) offer("No pude abrir la cámara. Revisá que tenga permiso.");
    } finally {
      clearTimeout(slow);
    }
  })().finally(() => { starting = null; });

  window.serenaScan = onScan; // permite probar sin cámara desde la consola
  start();

  document.addEventListener("visibilitychange", () => { document.hidden ? stop() : start(); });
  addEventListener("pagehide", stop);
  addEventListener("pageshow", (e) => { if (e.persisted) start(); });
})();
