const API_BASE = (location.hostname === "localhost" || location.hostname === "127.0.0.1")
  ? "http://localhost:8000" : window.location.origin.replace(/\/web$/, "");

function getParam(key){
  const u = new URL(location.href);
  return u.searchParams.get(key);
}

(async function(){
  const id = getParam("id");
  const img = document.getElementById("finalImg");
  if(!id){ img.alt = "No image id"; return; }

  // We already know the storage path on the server: /static/submissions/<id>.png
  img.src = `${API_BASE}/static/submissions/${encodeURIComponent(id)}.png`;
})();
