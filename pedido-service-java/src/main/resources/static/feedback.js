const params = new URLSearchParams(window.location.search);
const id = params.get("id");

document.getElementById("pid").textContent = id || "(não informado)";

document.getElementById("btnConsultar").addEventListener("click", () => {
  window.location.href = `consultar.html?id=${id}`;
});

document.getElementById("btnHome").addEventListener("click", () => {
  window.location.href = "home.html";
});
