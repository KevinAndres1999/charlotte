(function () {
  async function loadComponent(target, fileName) {
    try {
      const response = await fetch("/components/" + fileName, { cache: "no-cache" });
      if (!response.ok) {
        throw new Error("No se pudo cargar " + fileName + " (" + response.status + ")");
      }
      const html = await response.text();
      target.innerHTML = html;
    } catch (error) {
      console.error("Error cargando componente", fileName, error);
    }
  }

  async function initIncludes() {
    const includeNodes = document.querySelectorAll("[data-include]");
    const tasks = [];

    includeNodes.forEach(function (node) {
      const includeName = (node.getAttribute("data-include") || "").trim();
      if (includeName === "header") {
        tasks.push(loadComponent(node, "header.html"));
      } else if (includeName === "footer") {
        tasks.push(loadComponent(node, "footer.html"));
      }
    });

    await Promise.all(tasks);
    document.dispatchEvent(new CustomEvent("componentsLoaded"));
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", initIncludes);
  } else {
    initIncludes();
  }
})();
