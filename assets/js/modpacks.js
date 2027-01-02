const packGrid = document.getElementById("pack-grid");
const packCount = document.getElementById("result-count");

loadData("modpacks")
  .then(packs => {
    packGrid.innerHTML = packs.map(pack => modCard(pack, { isPack: true })).join("");
    packCount.hidden = true;
    openLinkedMod();
  })
  .catch(() => {
    packCount.textContent = "The mod packs didn't load. Try refreshing the page.";
  });

window.addEventListener("hashchange", openLinkedMod);
