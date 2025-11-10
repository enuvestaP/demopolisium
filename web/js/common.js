// Common helpers for all pages

export async function fetchRegion() {
  try {
    const res = await fetch("https://ipapi.co/json/");
    const data = await res.json();
    // Map country/continent to our buckets
    const c = (data.continent_code || "").toUpperCase();
    const country = (data.country || "").toUpperCase();
    // rough buckets
    const map = {
      "EU": "Europe",
      "AS": "Asia",
      "NA": country === "US" ? "USA" : "North America",
      "SA": "South America",
      "AF": "Africa",
      "OC": "Oceania",
      "AN": "Antarctica"
    };
    return map[c] || "Unknown";
  } catch (e) {
    return "Unknown";
  }
}

export function qs(sel, root=document){ return root.querySelector(sel); }
export function qsa(sel, root=document){ return [...root.querySelectorAll(sel)]; }
export function clamp(v,min,max){ return Math.max(min, Math.min(max, v)); }

export function steppedValue(raw, steps=3) {
  // raw is [-100..100]; convert to integer step in [-steps..steps]
  const t = clamp(raw, -100, 100) / 100; // -1..1
  return Math.round(t * steps);
}

export function byId(id){ return document.getElementById(id); }
