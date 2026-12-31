// Universal PDF's engine words its own errors through its translator. Here the
// screens word them (Papers.tsx), so the engine gets a translator that hands
// back the key: an error's message is then a stable code to tell errors apart.
export type BasicTranslator = (key: string, vars?: Record<string, unknown>) => string;

export function getT(): BasicTranslator {
  return (key) => key;
}
