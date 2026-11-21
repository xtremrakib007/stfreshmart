// Languages for the shop. i18n.js is an exact copy of the Sales App's
// js/i18n.js: it translates the page's English text as it appears, using the
// lists in ./i18n/<lang>.js. English (the default) runs nothing.
//
// Loaded after the page has started (from the top bar), so the translated
// text never clashes with the HTML the server built.

export interface Language {
  code: string;
  native: string;
  checked: boolean;
}
export interface Languages {
  lang: string;
  set: (code: string) => void;
  choices: (checked: string[], isAdmin: boolean) => Language[];
}

export async function loadLanguages(): Promise<Languages> {
  const I = (await import('./i18n.js')).default as Languages;
  await Promise.all([
    import('./i18n/ms.js'),
    import('./i18n/bn.js'),
    import('./i18n/hi.js'),
    import('./i18n/ur.js'),
    import('./i18n/ne.js'),
    import('./i18n/th.js'),
  ]);
  return I;
}

/**
 * Who sees which language in the picker: English and the languages the shop
 * turned on (Admin → Settings); admins also see the rest, to review them.
 * Someone already reading a language keeps it in the list.
 */
export function pickerLanguages(I: Languages, turnedOn: string[], isAdmin: boolean): Language[] {
  return I.choices([...turnedOn, I.lang], isAdmin);
}
