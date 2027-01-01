// Adds the list of tools from data/tools.json under Tools in the header.
// It opens on hover or keyboard focus. On touch screens, Tools opens its page.

(() => {
  const root = new URL("../../", document.currentScript.src);
  const link = document.querySelector('.site-header nav a[href$="tools.html"]');
  if (!link) return;

  fetch(new URL("data/tools.json", root), { cache: "no-cache" })
    .then(response => response.ok ? response.json() : [])
    .then(tools => {
      if (!tools.length) return;
      const menu = document.createElement("div");
      const list = document.createElement("ul");
      menu.className = "nav-menu";

      for (const tool of tools) {
        const item = document.createElement("a");
        const icon = new Image(28, 28);
        item.href = new URL(tool.page, root);
        icon.src = new URL(tool.icon, root);
        icon.alt = "";
        item.append(icon, tool.name);
        if (item.pathname === location.pathname) item.setAttribute("aria-current", "page");
        const row = document.createElement("li");
        row.append(item);
        list.append(row);
      }

      const focused = document.activeElement === link;
      link.replaceWith(menu);
      menu.append(link, list);
      if (focused) link.focus();

      // Escape closes the list until the pointer or focus comes back
      menu.addEventListener("keydown", event => {
        if (event.key !== "Escape") return;
        link.focus();
        menu.classList.add("closed");
      });
      for (const type of ["mouseleave", "mouseenter"]) menu.addEventListener(type, () => menu.classList.remove("closed"));
      menu.addEventListener("focusout", event => {
        if (!menu.contains(event.relatedTarget)) menu.classList.remove("closed");
      });
    })
    .catch(() => {}); // The Tools link still works on its own
})();
