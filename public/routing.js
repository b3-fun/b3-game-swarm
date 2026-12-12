// Only the forward sailing game belongs in Studio. A pirate theme alone
// shouldn't swallow a puzzle, combat mechanic or a different perspective.
export function preferStudio(prompt) {
  const text = String(prompt ?? "").toLowerCase().replace(/[-_]/g, " ").replace(/\s+/g, " ").trim();
  if (text.length > 420) return false;
  if (!/\b(pirates?|pirate ?ships?|buccaneers?|corsairs?|galleons?|schooners?|sloops?|sailboats?|sailing|tall ships?)\b/.test(text)
    && !(/\bsails?\b/.test(text) && /\b(boats?|ships?|islands?|ocean|sea|seas)\b/.test(text))) return false;
  if (/\b(2 ?d|two dimensional|top down|side view|side ?scroll\w*|isometric|pixel\w*|canvas|first person|open world|free roam|space pirates?)\b/.test(text)) return false;

  // Unknown mechanics stay in Canvas. Match whole words so incidental
  // substrings (e.g. "ship" in "spaceship") cannot select this route.
  // A timed collection challenge uses the voyage clock. An actual race
  // against other boats still needs a custom course and opponents.
  const remaining = text
    .replace(/\b(?:race|racing) (?:against (?:time|the clock)|to (?:collect|grab|gather|find|pick up))\b/g, "")
    .replace(/\bi['’]d (?:love|like)\b/g, "")
    .replace(/\b(?:make|create|build|give|generate|design|code|play|want|like|can|could|should|let|please|my|me|i|you|a|an|the|it|is|in|where|that|which|and|or|with|to|for|at|as|of|by|on|only|but|no|without|from|have|be|using|use|this|there|are|some|around|through|between|across|before|against|out|up|down|left|right|over|all|just|while|get|go|more|little|small|big|lots|many|few|new|simple|fun|cool|cute|beautiful|easy|fast|slow|hard|colorful|3d|3 dimensional|arcade|game|simulator)\b/g, "")
    .replace(/\b(?:pirates?|pirate ?ships?|buccaneers?|corsairs?|galleons?|schooners?|sloops?|sailboats?|ships?|boats?|voyage|sailing|sails?|captain|steer(?:ing)?|control(?:s|ling)?|pilot|navigate|move|drive|dodge|dodging|avoid(?:ing)?|collect(?:ing)?|gather(?:ing)?|pick(?:ing)?|find(?:ing)?|hunt(?:ing)?|grab(?:bing)?|gold(?:en)?|floating|treasures?|chests?|loot|coins?|islands?|isles?|palm|trees?|tropical|water|ocean|seas?|waves?|kraken|monster|rivals?|enemies|enemy|other|tall|wind|boost|gust|arrows?|keys?|keyboard|wasd|spacebar|space|press|touch|buttons?)\b/g, "")
    .replace(/\b(?:time|timed|limit|timer|countdown|clock|beat|runs?|seconds?|minutes?|one|two|three|\d+(?:s|m)?|red|blue|green|purple|orange|pink|yellow|white|black|stormy?|storms?|rainy?|rain|sunny|day|night|sunset|sky|calm|rough|seas|weather|speed|faster|slower|easier|harder)\b/g, "");
  return !/[\p{L}\p{N}]/u.test(remaining);
}
