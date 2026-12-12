/** Best-effort current position for proof-of-delivery stamps (never blocks the action for long). */
export function currentPosition(timeout = 6000): Promise<{ lat?: number; lng?: number }> {
  return new Promise((resolve) => {
    if (!('geolocation' in navigator)) return resolve({});
    const t = setTimeout(() => resolve({}), timeout);
    navigator.geolocation.getCurrentPosition(
      (p) => { clearTimeout(t); resolve({ lat: p.coords.latitude, lng: p.coords.longitude }); },
      () => { clearTimeout(t); resolve({}); },
      { enableHighAccuracy: true, maximumAge: 30000, timeout },
    );
  });
}
