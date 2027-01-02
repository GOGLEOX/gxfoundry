// Adds the list of tools from data/tools.json under Tools in the header.
// It opens on hover or with the arrow button, which works for touch and keyboards too.

// On phones, the Menu button opens the links.
document.querySelector(".menu-button").addEventListener("click", event => {
  const open = document.querySelector(".site-header").classList.toggle("menu-open");
  event.currentTarget.setAttribute("aria-expanded", open);
});

document.querySelector(".site-header").addEventListener("keydown", event => {
  const header = event.currentTarget;
  const button = header.querySelector(".menu-button");
  if (event.key !== "Escape" || event.defaultPrevented || !header.classList.contains("menu-open")) return;
  header.classList.remove("menu-open");
  button.setAttribute("aria-expanded", "false");
  button.focus();
});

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
      const toggle = document.createElement("button");
      toggle.type = "button";
      toggle.className = "nav-toggle";
      toggle.setAttribute("aria-label", "List of tools");
      list.id = "tools-menu";
      toggle.setAttribute("aria-controls", list.id);
      const open = on => {
        menu.classList.toggle("open", on);
        toggle.setAttribute("aria-expanded", on);
      };
      open(false);
      toggle.addEventListener("click", () => {
        menu.classList.remove("closed");
        open(!menu.classList.contains("open"));
      });
      document.addEventListener("click", event => {
        if (!menu.contains(event.target)) open(false);
      });
      menu.append(link, toggle, list);
      if (focused) link.focus();

      // Escape closes the list until the pointer or focus comes back
      menu.addEventListener("keydown", event => {
        if (event.key !== "Escape") return;
        if (menu.classList.contains("open")) event.preventDefault();
        if (list.contains(document.activeElement)) toggle.focus();
        open(false);
        menu.classList.add("closed");
      });
      for (const type of ["mouseleave", "mouseenter"]) menu.addEventListener(type, () => menu.classList.remove("closed"));
      menu.addEventListener("focusout", event => {
        if (!event.relatedTarget || menu.contains(event.relatedTarget)) return;
        open(false);
        menu.classList.remove("closed");
      });
    })
    .catch(() => {}); // The Tools link still works on its own
})();
