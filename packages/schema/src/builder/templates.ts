/*
 * The pages an editor can start from. Their sample text says what to write, in the language of the
 * page being made. It promises nothing in the client's name: figures are `00`, a testimonial asks
 * for a real one, and buttons go to a section of the same page.
 */
import type { Builder, TemplateDef } from './index.js';
import type { CPBlock, CPSection } from './types.js';

type Texts = { en: string; fr: string; ar: string };

/** Picks a text in the page's language (`fr-MA` reads French), else in English. */
const texts = (locale = 'en') => {
  const lang = locale.split('-')[0] as keyof Texts;
  return (en: string, fr: string, ar: string) => ({ en, fr, ar })[lang] ?? en;
};
type T = ReturnType<typeof texts>;

type SectionOptions = Partial<Pick<CPSection, 'bg' | 'space' | 'width' | 'valign' | 'anchor'>>;
const section = (b: Builder, layout: string, columns: CPBlock[][], o: SectionOptions = {}): CPSection => ({
  ...b.newSection(layout, columns),
  ...o,
});

const p = (...lines: string[]) => lines.map((x) => `<p>${x}</p>`).join('');
const noImage = () => ({ src: '', alt: '' });
const heading = (b: Builder, title: string, subtitle = '', align = 'start') =>
  b.newBlock('heading', { title, subtitle, align });

/* ---------- parts several pages share */
const contactForm = (b: Builder, t: T) =>
  b.newBlock('form', {
    fields: [
      { label: t('Name', 'Nom', 'الاسم'), type: 'text', width: 'half', required: true },
      { label: t('E-mail', 'E-mail', 'البريد الإلكتروني'), type: 'email', width: 'half', required: true },
      { label: t('Message', 'Message', 'الرسالة'), type: 'textarea', width: 'full', required: true },
    ].map((x) => ({ ...x, placeholder: '', options: '', help: '' })),
    submitLabel: t('Send', 'Envoyer', 'إرسال'),
    successTitle: t('Message sent', 'Message envoyé', 'تم إرسال الرسالة'),
    successText: t(
      'Thank you. We will answer as soon as we can.',
      'Merci. Nous vous répondrons dès que possible.',
      'شكرا لكم. سنجيبكم في أقرب وقت ممكن.',
    ),
  });

const services = (b: Builder, t: T, link = '') =>
  b.newBlock('cards', {
    columns: '3',
    items: [
      t('First service', 'Premier service', 'الخدمة الأولى'),
      t('Second service', 'Deuxième service', 'الخدمة الثانية'),
      t('Third service', 'Troisième service', 'الخدمة الثالثة'),
    ].map((title) => ({
      title,
      text: t(
        'Say in two sentences what the client gets and who it is for.',
        'Dites en deux phrases ce que le client obtient et à qui cela s’adresse.',
        'اشرح في جملتين ما يحصل عليه العميل ولمن تتوجه الخدمة.',
      ),
      image: noImage(),
      link: link
        ? { label: t('Ask for a quote', 'Demander un devis', 'طلب عرض سعر'), href: link }
        : { label: '', href: '' },
    })),
  });

const figures = (b: Builder, t: T) =>
  b.newBlock('figures', {
    columns: '3',
    items: [
      t('years of experience', 'années d’expérience', 'سنوات من الخبرة'),
      t('projects delivered', 'projets livrés', 'مشاريع منجزة'),
      t('people in the team', 'personnes dans l’équipe', 'أشخاص في الفريق'),
    ].map((label) => ({ value: '00', label, note: '' })),
  });

const testimonials = (b: Builder, t: T, n = 3) =>
  b.newBlock('testimonials', {
    columns: String(n),
    items: Array.from({ length: n }, () => ({
      quote: t(
        'Copy here what a client told you, in their own words and with their agreement.',
        'Recopiez ici ce qu’un client vous a dit, avec ses mots et son accord.',
        'انقل هنا ما قاله لك أحد العملاء، بكلماته وبموافقته.',
      ),
      name: t('First and last name', 'Prénom et nom', 'الاسم الكامل'),
      role: t('Role, company', 'Fonction, entreprise', 'المنصب، الشركة'),
      photo: noImage(),
    })),
  });

const logos = (b: Builder, t: T) =>
  b.newBlock('logos', {
    items: [1, 2, 3, 4].map((n) => ({
      image: noImage(),
      name: `${t('Partner', 'Partenaire', 'شريك')} ${n}`,
      href: '',
    })),
  });

const map = (b: Builder, t: T) =>
  b.newBlock('map', {
    title: t('Our office', 'Nos bureaux', 'مكاتبنا'),
    address: t(
      'Number, street\nPostcode, city',
      'Numéro, rue\nCode postal, ville',
      'الرقم، الشارع\nالرمز البريدي، المدينة',
    ),
    details: t(
      'Monday to Friday, 9:00 to 18:00',
      'Du lundi au vendredi, de 9 h à 18 h',
      'من الاثنين إلى الجمعة، من 9:00 إلى 18:00',
    ),
  });

const questions = (b: Builder, t: T) =>
  b.newBlock('faq', {
    firstOpen: true,
    items: [
      {
        question: t('How do I ask for a quote?', 'Comment demander un devis ?', 'كيف أطلب عرض سعر؟'),
        answer: p(
          t(
            'Write to us with your need, your city and your date. Say here how long you take to answer.',
            'Écrivez-nous avec votre besoin, votre ville et votre date. Précisez ici votre délai de réponse.',
            'راسلونا مع ذكر حاجتكم ومدينتكم والتاريخ المطلوب. حدد هنا مدة الرد.',
          ),
        ),
      },
      {
        question: t('Where do you work?', 'Où intervenez-vous ?', 'أين تقدمون خدماتكم؟'),
        answer: p(
          t(
            'Name the cities and regions, and whether you travel elsewhere.',
            'Citez les villes et les régions, et dites si vous vous déplacez ailleurs.',
            'اذكر المدن والجهات، وهل تتنقلون إلى أماكن أخرى.',
          ),
        ),
      },
      {
        question: t('How does a project go?', 'Comment se déroule un projet ?', 'كيف تسير مراحل المشروع؟'),
        answer: p(
          t(
            'List the steps, from the first call to delivery, with how long each one takes.',
            'Listez les étapes, du premier appel à la livraison, avec la durée de chacune.',
            'اذكر المراحل من أول اتصال إلى التسليم، مع مدة كل مرحلة.',
          ),
        ),
      },
    ],
  });

const banner = (b: Builder, t: T) =>
  b.newBlock('banner', {
    title: t('Shall we talk about your project?', 'Parlons de votre projet', 'لنتحدث عن مشروعكم'),
    text: t(
      'Tell us what you need. The first conversation commits you to nothing.',
      'Dites-nous ce dont vous avez besoin. Le premier échange ne vous engage à rien.',
      'أخبرونا بما تحتاجون إليه. المحادثة الأولى لا تلزمكم بشيء.',
    ),
    buttons: [{ label: t('Contact us', 'Nous contacter', 'اتصلوا بنا'), href: '#contact' }],
  });

const contactSection = (b: Builder, t: T) =>
  section(
    b,
    '1-1',
    [
      [
        heading(
          b,
          t('Contact us', 'Nous contacter', 'اتصلوا بنا'),
          t('We read every message.', 'Nous lisons chaque message.', 'نقرأ كل رسالة تصلنا.'),
        ),
      ],
      [contactForm(b, t)],
    ],
    { anchor: 'contact' },
  );

export const DEFAULT_TEMPLATES: TemplateDef[] = [
  {
    key: 'blank',
    label: { en: 'Blank page', fr: 'Page vierge', ar: 'صفحة فارغة' },
    description: { en: 'A header and one empty section.', fr: 'Un en-tête et une section vide.', ar: 'رأس وقسم فارغ.' },
    build: (title, b) => ({ ...b.emptyDoc(title), sections: [b.newSection(undefined, [[b.newBlock('text')]])] }),
  },
  {
    key: 'article',
    label: { en: 'Content page', fr: 'Page de contenu', ar: 'صفحة محتوى' },
    description: {
      en: 'One comfortable reading column, for long text.',
      fr: 'Une colonne de lecture, pour un texte long.',
      ar: 'عمود واحد مريح للقراءة، لنص طويل.',
    },
    build: (title, b) => ({
      ...b.emptyDoc(title),
      sections: [
        {
          ...b.newSection(undefined, [[b.newBlock('text'), b.newBlock('image'), b.newBlock('text')]]),
          width: 'narrow',
        },
      ],
    }),
  },
  {
    key: 'home',
    label: { en: 'Home page', fr: 'Page d’accueil', ar: 'الصفحة الرئيسية' },
    description: {
      en: 'Hero, services, figures, testimonials and a contact form.',
      fr: 'Bandeau, services, chiffres, témoignages et formulaire de contact.',
      ar: 'واجهة وخدمات وأرقام وشهادات واستمارة اتصال.',
    },
    build: (title, b, locale) => {
      const t = texts(locale);
      const doc = b.emptyDoc(title);
      return {
        ...doc,
        hero: { ...doc.hero, style: 'none' },
        sections: [
          section(b, '1', [
            [
              b.newBlock('hero', {
                title,
                lead: t(
                  'One sentence that says what you do, for whom and where.',
                  'Une phrase qui dit ce que vous faites, pour qui et où.',
                  'جملة واحدة تقول ما تفعلونه ولمن وأين.',
                ),
                height: 'full',
                buttons: [
                  { label: t('Contact us', 'Nous contacter', 'اتصلوا بنا'), href: '#contact' },
                  { label: t('Our services', 'Nos services', 'خدماتنا'), href: '#services' },
                ],
              }),
            ],
          ]),
          section(b, '1', [[heading(b, t('Our services', 'Nos services', 'خدماتنا')), services(b, t)]], {
            anchor: 'services',
          }),
          section(b, '1', [[figures(b, t)]], { bg: 'muted' }),
          section(b, '1', [[banner(b, t)]]),
          section(b, '1', [
            [
              heading(b, t('What our clients say', 'Ce que disent nos clients', 'ماذا يقول عملاؤنا')),
              testimonials(b, t),
            ],
          ]),
          contactSection(b, t),
        ],
      };
    },
  },
  {
    key: 'about',
    label: { en: 'About', fr: 'À propos', ar: 'من نحن' },
    description: {
      en: 'Your story, your figures, your pictures and your partners.',
      fr: 'Votre histoire, vos chiffres, vos images et vos partenaires.',
      ar: 'قصتكم وأرقامكم وصوركم وشركاؤكم.',
    },
    build: (title, b, locale) => {
      const t = texts(locale);
      const doc = b.emptyDoc(title);
      return {
        ...doc,
        hero: {
          ...doc.hero,
          lead: t('Who you are, in one sentence.', 'Qui vous êtes, en une phrase.', 'من أنتم، في جملة واحدة.'),
        },
        sections: [
          section(
            b,
            '1-1',
            [
              [
                heading(b, t('Our story', 'Notre histoire', 'قصتنا')),
                b.newBlock('text', {
                  body: p(
                    t(
                      'Say when and why the company was created, and what has changed since.',
                      'Racontez quand et pourquoi l’entreprise a été créée, et ce qui a changé depuis.',
                      'احكِ متى ولماذا تأسست الشركة، وما الذي تغير منذ ذلك الحين.',
                    ),
                    t(
                      'Then say what matters to you in your work, with an example.',
                      'Dites ensuite ce qui compte pour vous dans votre travail, avec un exemple.',
                      'ثم اذكر ما يهمكم في عملكم، مع مثال.',
                    ),
                  ),
                }),
              ],
              [b.newBlock('image')],
            ],
            { valign: 'center' },
          ),
          section(b, '1', [[figures(b, t)]], { bg: 'muted' }),
          section(b, '1', [
            [heading(b, t('In pictures', 'En images', 'بالصور')), b.newBlock('gallery', { items: emptyImages(6) })],
          ]),
          section(b, '1', [[heading(b, t('Our partners', 'Nos partenaires', 'شركاؤنا'), '', 'center'), logos(b, t)]]),
        ],
      };
    },
  },
  {
    key: 'services',
    label: { en: 'Services', fr: 'Services', ar: 'الخدمات' },
    description: {
      en: 'What you offer, the usual questions, and how to reach you.',
      fr: 'Ce que vous proposez, les questions habituelles et comment vous joindre.',
      ar: 'ما تقدمونه والأسئلة المعتادة وكيفية الاتصال بكم.',
    },
    build: (title, b, locale) => {
      const t = texts(locale);
      const doc = b.emptyDoc(title);
      return {
        ...doc,
        hero: {
          ...doc.hero,
          lead: t(
            'What you offer, and what sets it apart.',
            'Ce que vous proposez, et ce qui fait la différence.',
            'ما تقدمونه، وما الذي يميزه.',
          ),
        },
        sections: [
          section(b, '1', [[services(b, t, '#contact')]]),
          section(
            b,
            '1',
            [[heading(b, t('Frequent questions', 'Questions fréquentes', 'أسئلة شائعة')), questions(b, t)]],
            { width: 'narrow', bg: 'muted' },
          ),
          contactSection(b, t),
        ],
      };
    },
  },
  {
    key: 'landing',
    label: { en: 'Landing page', fr: 'Page de campagne', ar: 'صفحة حملة' },
    description: {
      en: 'One offer and one action: for a campaign or an advert.',
      fr: 'Une offre et une seule action : pour une campagne ou une publicité.',
      ar: 'عرض واحد وإجراء واحد: لحملة أو إعلان.',
    },
    build: (title, b, locale) => {
      const t = texts(locale);
      const doc = b.emptyDoc(title);
      return {
        ...doc,
        hero: { ...doc.hero, style: 'none' },
        sections: [
          section(b, '1', [
            [
              b.newBlock('hero', {
                title,
                lead: t(
                  'What the visitor gains, and until when the offer lasts.',
                  'Ce que le visiteur y gagne, et jusqu’à quand dure l’offre.',
                  'ما يستفيده الزائر، وإلى متى يستمر العرض.',
                ),
                align: 'center',
                buttons: [{ label: t('I am interested', 'Je suis intéressé', 'أنا مهتم'), href: '#contact' }],
              }),
            ],
          ]),
          section(b, '1', [
            [
              b.newBlock('cards', {
                columns: '3',
                items: [
                  t('First benefit', 'Premier avantage', 'الميزة الأولى'),
                  t('Second benefit', 'Deuxième avantage', 'الميزة الثانية'),
                  t('Third benefit', 'Troisième avantage', 'الميزة الثالثة'),
                ].map((x) => ({
                  title: x,
                  text: t(
                    'A concrete result, in one sentence.',
                    'Un résultat concret, en une phrase.',
                    'نتيجة ملموسة في جملة واحدة.',
                  ),
                  image: noImage(),
                  link: { label: '', href: '' },
                })),
              }),
            ],
          ]),
          section(b, '1', [[testimonials(b, t, 1)]], { width: 'narrow', bg: 'muted' }),
          contactSection(b, t),
        ],
      };
    },
  },
  {
    key: 'contact',
    label: { en: 'Contact', fr: 'Contact', ar: 'اتصل بنا' },
    description: {
      en: 'A form beside your address, with directions.',
      fr: 'Un formulaire à côté de votre adresse, avec l’itinéraire.',
      ar: 'استمارة بجانب عنوانكم، مع الاتجاهات.',
    },
    build: (title, b, locale) => {
      const t = texts(locale);
      const doc = b.emptyDoc(title);
      return {
        ...doc,
        hero: {
          ...doc.hero,
          lead: t(
            'A question, a project? Write to us or come and see us.',
            'Une question, un projet ? Écrivez-nous ou venez nous voir.',
            'لديكم سؤال أو مشروع؟ راسلونا أو زورونا.',
          ),
        },
        sections: [section(b, '1-1', [[contactForm(b, t)], [map(b, t)]])],
      };
    },
  },
  {
    key: 'faq',
    label: { en: 'Questions and answers', fr: 'Questions fréquentes', ar: 'الأسئلة الشائعة' },
    description: {
      en: 'Questions that open on their answer, then a form to ask another.',
      fr: 'Des questions qui s’ouvrent sur leur réponse, puis un formulaire pour en poser une autre.',
      ar: 'أسئلة تنفتح على أجوبتها، ثم استمارة لطرح سؤال آخر.',
    },
    build: (title, b, locale) => {
      const t = texts(locale);
      const doc = b.emptyDoc(title);
      return {
        ...doc,
        sections: [section(b, '1', [[questions(b, t)]], { width: 'narrow' }), contactSection(b, t)],
      };
    },
  },
];

function emptyImages(n: number) {
  return Array.from({ length: n }, () => ({ image: noImage(), caption: '' }));
}
