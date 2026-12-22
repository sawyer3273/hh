const TRANSLIT: Record<string, string> = {
  а: 'a', б: 'b', в: 'v', г: 'g', д: 'd', е: 'e', ё: 'e', ж: 'zh', з: 'z', и: 'i',
  й: 'y', к: 'k', л: 'l', м: 'm', н: 'n', о: 'o', п: 'p', р: 'r', с: 's', т: 't',
  у: 'u', ф: 'f', х: 'h', ц: 'ts', ч: 'ch', ш: 'sh', щ: 'sch', ъ: '', ы: 'y', ь: '',
  э: 'e', ю: 'yu', я: 'ya',
};

const SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

/** Слаг: только латиница, цифры и дефис, без дефиса в начале/конце. */
export function slugify(input: string): string {
  const transliterated = Array.from(input.toLowerCase())
    .map((ch) => TRANSLIT[ch] ?? ch)
    .join('');

  return transliterated
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80)
    .replace(/-+$/g, '');
}

export function isValidSlug(slug: string): boolean {
  return slug.length >= 1 && slug.length <= 80 && SLUG_RE.test(slug);
}

/** Подбирает свободный слаг: base, base-2, base-3, ... */
export function uniqueSlug(base: string, taken: (slug: string) => boolean): string {
  const root = base || 'parser';
  if (!taken(root)) return root;

  for (let i = 2; i < 10_000; i++) {
    const candidate = `${root}-${i}`;
    if (!taken(candidate)) return candidate;
  }
  return `${root}-${Date.now()}`;
}
