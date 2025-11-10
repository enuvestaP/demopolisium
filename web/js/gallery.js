const API_BASE = (location.hostname === "localhost" || location.hostname === "127.0.0.1")
  ? "http://localhost:8000" : window.location.origin.replace(/\/web$/, "");

async function loadLatest(){
  const res = await fetch(`${API_BASE}/api/gallery/latest?limit=6`);
  const items = await res.json();
  const grid = document.getElementById("grid");
  grid.innerHTML = "";
  items.forEach(it=>{
    const card = document.createElement("div");
    card.className = "card";
    const img = document.createElement("img");
    img.src = `${API_BASE}${it.image_url}`;
    img.alt = "submission";
    card.appendChild(img);
    grid.appendChild(card);
  });
}

loadLatest();
