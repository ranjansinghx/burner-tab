// popup.js

function fmtAge(createdAt) {
  const secs = Math.max(0, Math.floor((Date.now() - createdAt) / 1000));
  if (secs < 60) return secs + "s ago";
  const mins = Math.floor(secs / 60);
  if (mins < 60) return mins + "m ago";
  const hrs = Math.floor(mins / 60);
  return hrs + "h ago";
}

function el(tag, opts, children) {
  const node = document.createElement(tag);
  if (opts) {
    if (opts.className) node.className = opts.className;
    if (opts.text != null) node.textContent = opts.text;
  }
  (children || []).forEach((c) => node.appendChild(c));
  return node;
}

async function renderList() {
  const listEl = document.getElementById("list");
  const headerEl = document.getElementById("listHeader");
  const burners = await browser.runtime.sendMessage({ type: "list-burners" });

  listEl.replaceChildren();
  headerEl.textContent = "Active burners" + (burners.length ? " (" + burners.length + ")" : "");

  if (!burners.length) {
    listEl.appendChild(
      el("div", {
        className: "empty",
        text: "No active burners. Open one above — it'll show up here until you close it.",
      })
    );
    return;
  }

  burners
    .sort((a, b) => b.createdAt - a.createdAt)
    .forEach((b) => {
      const flame = el("div", { className: "flame" });
      const name = el("div", { className: "name", text: b.name });
      const age = el("div", { className: "age", text: "opened " + fmtAge(b.createdAt) });
      const info = el("div", { className: "info" }, [name, age]);
      const destroyBtn = el("button", { className: "destroy", text: "Destroy now" });
      destroyBtn.addEventListener("click", async () => {
        destroyBtn.disabled = true;
        destroyBtn.textContent = "…";
        await browser.runtime.sendMessage({ type: "destroy-burner", cookieStoreId: b.cookieStoreId });
        renderList();
      });
      listEl.appendChild(el("div", { className: "burner-row" }, [flame, info, destroyBtn]));
    });
}

document.getElementById("newBtn").addEventListener("click", async () => {
  const btn = document.getElementById("newBtn");
  const input = document.getElementById("urlInput");
  btn.disabled = true;
  btn.textContent = "Opening…";
  const result = await browser.runtime.sendMessage({ type: "new-burner", url: input.value });
  btn.disabled = false;
  btn.textContent = "New Burner Tab";
  if (result && result.ok) {
    input.value = "";
    renderList();
  }
});

document.getElementById("urlInput").addEventListener("keydown", (e) => {
  if (e.key === "Enter") document.getElementById("newBtn").click();
});

renderList();
setInterval(renderList, 5000);
