/**
 * The words platforms print on items, per interface language. Adapters read labels only through
 * these tables, and treat a page in any other language as unreadable rather than guess (the
 * per-item source becomes `unknown`). Non-English entries are from the platforms' public
 * translations and need live verification (docs/manual-testing.md).
 */
export interface Labels {
  /** Exact labels on ads: Sponsored, Promoted, Ad. */
  sponsored: readonly string[];
  /** Instagram's branded-content label. */
  paidPartnership: readonly string[];
  /** Exact labels on recommended items. */
  suggested: readonly string[];
  /** Button words that offer to follow the author ("Follow", "Follow Ada"). */
  follow: readonly string[];
  /** LinkedIn's button word for inviting someone to your network. */
  connect: readonly string[];
  /** LinkedIn headers that show a post because someone in your network reacted to it. */
  activity: readonly string[];
  /** Reddit's context line on recommended posts, matched at the start. */
  recommended: readonly string[];
  /** Live-stream badges. */
  live: readonly string[];
  /** Instagram's carousel "next" control. */
  next: readonly string[];
  /** X home tabs. */
  forYou: readonly string[];
  following: readonly string[];
}

const LABELS = {
  en: {
    sponsored: ['Sponsored', 'Promoted', 'Ad'],
    paidPartnership: ['Paid partnership'],
    suggested: ['Suggested for you', 'Suggested posts', 'Suggested'],
    follow: ['Follow'],
    connect: ['Connect'],
    activity: [
      'commented on this',
      'likes this',
      'reposted this',
      'celebrates this',
      'finds this insightful',
      'finds this funny',
      'loves this',
      'supports this',
      'is curious about this',
    ],
    recommended: ['Because you', 'Popular on Reddit', 'Similar to'],
    live: ['LIVE', 'Live'],
    next: ['Next'],
    forYou: ['For you'],
    following: ['Following'],
  },
  fr: {
    sponsored: ['Sponsorisé', 'Sponsorisée', 'Contenu sponsorisé', 'Promu', 'Publicité'],
    paidPartnership: ['Partenariat rémunéré'],
    suggested: ['Suggestions pour vous', 'Publications suggérées', 'Suggestion', 'Suggéré'],
    follow: ['Suivre'],
    connect: ['Se connecter'],
    activity: [
      'a commenté ceci',
      'aime ça',
      'a republié ceci',
      'salue ceci',
      'trouve ça instructif',
      'trouve ça drôle',
      'adore ça',
      'soutient ceci',
    ],
    recommended: ['Parce que vous', 'Populaire sur Reddit', 'Similaire à'],
    live: ['EN DIRECT', 'En direct'],
    next: ['Suivant'],
    forYou: ['Pour vous'],
    following: ['Abonnements'],
  },
  de: {
    sponsored: ['Gesponsert', 'Anzeige', 'Werbung'],
    paidPartnership: ['Bezahlte Partnerschaft'],
    suggested: ['Vorschläge für dich', 'Vorgeschlagene Beiträge', 'Vorgeschlagen'],
    follow: ['Folgen'],
    connect: ['Vernetzen'],
    activity: [
      'hat dies kommentiert',
      'gefällt das',
      'hat dies reposted',
      'applaudiert',
      'findet das hilfreich',
      'findet das lustig',
      'liebt das',
      'unterstützt das',
    ],
    recommended: ['Weil du', 'Beliebt auf Reddit', 'Ähnlich wie'],
    live: ['LIVE', 'Live'],
    next: ['Weiter'],
    forYou: ['Für dich'],
    following: ['Folge ich'],
  },
  es: {
    sponsored: ['Patrocinado', 'Promocionado', 'Anuncio', 'Publicidad'],
    paidPartnership: ['Colaboración pagada'],
    suggested: ['Sugerencias para ti', 'Publicaciones sugeridas', 'Sugerido'],
    follow: ['Seguir'],
    connect: ['Conectar'],
    activity: [
      'ha comentado esto',
      'recomienda esto',
      'ha compartido esto',
      'celebra esto',
      'le parece interesante',
      'le parece divertido',
      'le encanta esto',
      'apoya esto',
    ],
    recommended: ['Porque visitaste', 'Popular en Reddit', 'Similar a'],
    live: ['EN VIVO', 'En vivo', 'EN DIRECTO'],
    next: ['Siguiente'],
    forYou: ['Para ti'],
    following: ['Siguiendo'],
  },
  pt: {
    sponsored: ['Patrocinado', 'Promovido', 'Anúncio', 'Publicidade'],
    paidPartnership: ['Parceria paga'],
    suggested: ['Sugestões para você', 'Publicações sugeridas', 'Sugerido'],
    follow: ['Seguir'],
    connect: ['Conectar'],
    activity: [
      'comentou isso',
      'gostou disso',
      'compartilhou isso',
      'parabenizou isso',
      'achou isso interessante',
      'achou isso engraçado',
      'amou isso',
      'apoia isso',
    ],
    recommended: ['Porque você', 'Popular no Reddit', 'Semelhante a'],
    live: ['AO VIVO', 'Ao vivo'],
    next: ['Avançar'],
    forYou: ['Para você'],
    following: ['Seguindo'],
  },
  it: {
    sponsored: ['Sponsorizzato', 'Sponsorizzata', 'Promosso', 'Annuncio'],
    paidPartnership: ['Partnership pagata'],
    suggested: ['Suggeriti per te', 'Post suggeriti', 'Suggerito'],
    follow: ['Segui'],
    connect: ['Collegati'],
    activity: [
      'ha commentato questo post',
      'consiglia questo post',
      'ha diffuso questo post',
      'festeggia questo post',
      'lo trova interessante',
      'lo trova divertente',
      'adora questo post',
      'sostiene questo post',
    ],
    recommended: ['Perché hai', 'Popolare su Reddit', 'Simile a'],
    live: ['IN DIRETTA', 'Live'],
    next: ['Avanti'],
    forYou: ['Per te'],
    following: ['Seguiti'],
  },
  nl: {
    sponsored: ['Gesponsord', 'Gepromoot', 'Advertentie'],
    paidPartnership: ['Betaald partnerschap'],
    suggested: ['Voorgesteld voor jou', 'Voorgestelde berichten', 'Voorgesteld'],
    follow: ['Volgen'],
    connect: ['Connectie maken'],
    activity: [
      'heeft hierop gereageerd',
      'vindt dit leuk',
      'heeft dit opnieuw geplaatst',
      'viert dit',
      'vindt dit verhelderend',
      'vindt dit grappig',
      'is hier dol op',
      'steunt dit',
    ],
    recommended: ['Omdat je', 'Populair op Reddit', 'Vergelijkbaar met'],
    live: ['LIVE', 'Live'],
    next: ['Volgende'],
    forYou: ['Voor jou'],
    following: ['Volgend'],
  },
} as const satisfies Record<string, Labels>;

export type Locale = keyof typeof LABELS;

const isLocale = (value: string): value is Locale => Object.hasOwn(LABELS, value);

/** The interface language of the page an element is on, when the tables cover it. */
export function pageLocale(el: Element): Locale | null {
  const primary = el.ownerDocument.documentElement.lang.split('-')[0]?.toLowerCase() ?? '';
  return isLocale(primary) ? primary : null;
}

/** The labels for the page's language, or null when the page is in a language not covered. */
export function labelsFor(el: Element): Labels | null {
  const locale = pageLocale(el);
  return locale ? LABELS[locale] : null;
}
