export function loadClampedNumber(
  storage,
  key,
  minimum,
  maximum,
  fallback,
) {
  try {
    const rawValue = storage.getItem(key);
    if (rawValue === null || rawValue.trim() === "") return fallback;
    const storedValue = Number(rawValue);
    if (Number.isFinite(storedValue)) {
      return Math.min(maximum, Math.max(minimum, storedValue));
    }
  } catch (error) {
    console.warn(`Unable to restore the "${key}" setting.`, error);
  }
  return fallback;
}

export function saveNumber(storage, key, value) {
  try {
    storage.setItem(key, String(value));
    return true;
  } catch (error) {
    console.warn(`Unable to save the "${key}" setting.`, error);
    return false;
  }
}
