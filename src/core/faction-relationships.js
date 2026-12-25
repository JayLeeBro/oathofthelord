export function areAlliedFactions(first, second) {
  return first === second ||
    (first === "bandit" && second === "nomad-bandit") ||
    (first === "nomad-bandit" && second === "bandit");
}
