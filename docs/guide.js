'use strict';
/* Symptom guide: fixed rules, no guessing. Danger signs stop the sale; only OTC and pharmacy-only medicines are ever suggested; no doses are given.
   Drawn from: Ghana Standard Treatment Guidelines 7th ed. (2017); Guidelines for Case Management of Malaria in Ghana 3rd ed. (2014);
   NHS Pharmacy First Scotland guidance (April 2024); NHS Dorset self care and OTC quick reference guide (2024). Where they differ, the more cautious rule is used. */
const CONDS = { asthma: 'Asthma', ulcer: 'Stomach ulcer or bleeding, now or before', nsaid: 'Bad reaction to aspirin, ibuprofen or diclofenac', kidney: 'Kidney disease', liver: 'Liver disease', bp: 'High blood pressure', heart: 'Heart disease or stroke', diabetes: 'Diabetes', thinner: 'Takes a blood thinner, such as warfarin', other: 'Takes any other regular medicine, or has another allergy' };
const DANGER = ['Very drowsy, confused, or has had a fit', 'Trouble breathing, or chest pain', 'Cannot drink, or vomits everything', 'Swelling of the face, lips or tongue', 'Stiff neck, or sudden very severe pain', 'Took too much of a medicine, or a poison', 'Weak immune system, for example HIV, cancer treatment or sickle cell disease'];
// re: generic name; form: allowed forms; min/max age in years; tab: youngest age for tablets; no/ask: conditions to avoid or for the pharmacist to weigh
const M = {
  para: { n: 'Paracetamol', re: /^paracetamol$/i, form: /tablet|syrup|suspension|suppository|drops|capsule/i, min: .25, tab: 10, ask: ['liver'], t: 'Check that no other medicine being taken contains paracetamol.' },
  ibu: { n: 'Ibuprofen', re: /^ibuprofen$/i, form: /tablet|syrup|suspension|capsule/i, min: .5, tab: 12, preg: 'no', no: ['asthma', 'ulcer', 'nsaid', 'kidney', 'heart', 'thinner'], ask: ['liver', 'bp'], t: 'Take with food. Not with another anti-inflammatory.' },
  gel: { n: 'Diclofenac gel', re: /^diclofenac/i, form: /gel/i, min: 14, preg: 'no', bf: 'ask', no: ['nsaid'], ask: ['asthma', 'ulcer', 'kidney', 'thinner'], t: 'On unbroken skin only.' },
  ors: { n: 'Oral rehydration salts', re: /^oral rehydration/i, min: 1, ask: ['kidney', 'liver', 'heart', 'diabetes'], t: 'The main treatment. Mix with clean water exactly as the sachet says.' },
  zinc: { n: 'Zinc', re: /^zinc( sulfate)?$/i, form: /tablet|syrup|solution|suspension/i, min: 1, max: 5, t: 'For young children, together with ORS.' },
  lop: { n: 'Loperamide', re: /^loperamide$/i, min: 18, preg: 'no', bf: 'no', ask: ['liver'], t: 'Adults only, short term. ORS still comes first.' },
  lac: { n: 'Lactulose', re: /^lactulose$/i, min: 1, preg: 'ask', ask: ['diabetes'], t: 'Can take two to three days to work.' },
  sen: { n: 'Senna', re: /^senna$/i, min: 12, preg: 'ask', bf: 'ask', t: 'Short-term use only.' },
  bis: { n: 'Bisacodyl', re: /^bisacodyl$/i, min: 18, preg: 'ask', bf: 'ask', t: 'Short-term use only.' },
  ant: { n: 'Antacid', re: /^(magnesium trisilicate|aluminium hydroxide \+ magnesium hydroxide)$/i, min: 12, preg: 'ask', no: ['kidney'], ask: ['heart'], t: 'Take other medicines at a different time.' },
  alg: { n: 'Alginate', re: /^sodium alginate/i, min: 12, ask: ['kidney', 'heart', 'bp'], t: 'After meals and at bedtime. Contains sodium.' },
  ome: { n: 'Omeprazole', re: /^omeprazole$/i, form: /capsule|tablet/i, min: 18, preg: 'ask', bf: 'ask', ask: ['liver', 'thinner'], t: 'No longer than 14 days without a doctor.' },
  sal: { n: 'Saline nose drops', re: /^sodium chloride$/i, form: /nasal/i, min: .25 },
  dec: { n: 'Decongestant nose drops', re: /^(xylo|oxy)metazoline$/i, form: /nasal/i, min: 12, preg: 'no', bf: 'ask', no: ['bp', 'heart'], ask: ['diabetes'], t: 'A few days only. Longer use makes the blockage worse.' },
  lin: { n: 'Simple linctus', re: /^simple linctus$/i, min: 6, ask: ['diabetes'] },
  gua: { n: 'Guaifenesin (chesty cough)', re: /^guaifenesin$/i, min: 12, preg: 'ask', bf: 'ask' },
  dex: { n: 'Dextromethorphan (dry cough)', re: /^dextromethorphan$/i, min: 12, preg: 'ask', bf: 'ask', ask: ['asthma', 'liver'], t: 'Can be misused. Not with antidepressants.' },
  ben: { n: 'Benzydamine', re: /^benzydamine$/i, min: 12, preg: 'ask', no: ['nsaid'], ask: ['asthma'] },
  chx: { n: 'Chlorhexidine mouthwash', re: /^chlorhexidine$/i, form: /mouthwash/i, min: 12, preg: 'ask', t: 'Can stain teeth with longer use.' },
  cet: { n: 'Cetirizine', re: /^cetirizine$/i, min: 2, tab: 6, preg: 'ask', bf: 'ask', ask: ['kidney', 'liver'] },
  lor: { n: 'Loratadine', re: /^loratadine$/i, min: 2, tab: 6, preg: 'ask', bf: 'ask', ask: ['liver'] },
  chl: { n: 'Chlorphenamine', re: /^chlorphenamine$/i, form: /tablet|syrup|solution/i, min: 1, tab: 6, preg: 'ask', bf: 'ask', ask: ['asthma', 'liver', 'heart'], t: 'Causes sleepiness: no driving, machines or alcohol.' },
  cal: { n: 'Calamine lotion', re: /^calamine$/i, min: .25, t: 'Not on broken or infected skin.' },
  hyd: { n: 'Hydrocortisone cream', re: /^hydrocortisone/i, form: /cream|ointment/i, min: 10, preg: 'ask', bf: 'ask', t: 'Thinly, for a few days. Not on the face, or on ringworm or infected skin.' },
  clo: { n: 'Clotrimazole cream', re: /^clotrimazole$/i, form: /^cream$/i, min: 1, preg: 'ask', t: 'Keep going after the rash clears, as the pack says.' },
  mic: { n: 'Miconazole cream', re: /^miconazole$/i, form: /^cream$/i, min: 1, preg: 'ask', bf: 'ask', no: ['thinner'], t: 'Can strengthen warfarin.' },
  ter: { n: 'Terbinafine cream', re: /^terbinafine$/i, form: /^cream$|^gel$/i, min: 16, preg: 'no', bf: 'no' },
  vag: { n: 'Clotrimazole, vaginal', re: /^clotrimazole$/i, form: /vaginal|pessary/i, min: 16, ask: ['diabetes'], t: 'Can weaken condoms.' },
  pil: { n: 'Haemorrhoid preparation', re: /^haemorrhoid/i, min: 18, preg: 'ask', bf: 'ask', t: 'About a week at most.' },
  meb: { n: 'Mebendazole', re: /^mebendazole$/i, min: 2, preg: 'no', bf: 'ask', t: 'Treat the household at the same time for threadworm.' },
  alb: { n: 'Albendazole', re: /^albendazole$/i, min: 2, preg: 'no', bf: 'ask', ask: ['liver'], t: 'Not for anyone who may be pregnant.' },
  rdt: { n: 'Malaria rapid test', re: /^malaria rapid test/i, min: 0, t: 'Test before any malaria medicine.' },
  al: { n: 'Artemether + lumefantrine', re: /^artemether \+ lumefantrine$/i, min: .5, no: [], ask: ['heart', 'other'], t: 'Choose the pack by body weight, not under 5 kg. Finish the full course, with fatty food or milk.' },
  asaq: { n: 'Artesunate + amodiaquine', re: /^artesunate \+ amodiaquine$/i, min: .5, no: ['liver'], ask: ['heart', 'other'], t: 'Choose the pack by body weight. Finish the full course.' }
};
const GUIDE = [
  { id: 'fever', n: 'Fever or suspected malaria', w: 'hot body chills shivering temperature malaria weakness', test: 1, minAge: .25, pregRefer: 1, meds: ['rdt', 'al', 'asaq', 'para'], flags: ['Fever for 3 days or more, or back after treatment', 'Yellow eyes, dark urine or very pale', 'Rash with the fever, or bleeding'], adv: 'Drink plenty. Sleep under a treated net.', back: 'not better in 2 days, or any danger sign appears' },
  { id: 'head', n: 'Headache', w: 'head pain migraine', minAge: 2, meds: ['para', 'ibu'], flags: ['Sudden and the worst ever, or after a head injury', 'Weakness, numbness, or trouble seeing or speaking', 'With fever: use the fever guide', 'Pregnant or recently gave birth', 'Keeps coming back, or painkillers have already failed'], adv: 'Drink water, rest and eat regularly. Check blood pressure.', back: 'not better in 2 to 3 days' },
  { id: 'pain', n: 'Muscle, joint or back pain', w: 'waist body pains sprain strain backache neck knee', minAge: 5, meds: ['para', 'ibu', 'gel'], flags: ['After a fall or accident, or cannot bear weight', 'Hot swollen joint, or fever', 'Leg weakness, numbness, or loss of bladder or bowel control', 'Weight loss, or had cancer before', 'Back pain starting at age 50 or over', 'Has lasted more than 4 weeks'], adv: 'Keep gently active. Avoid heavy lifting for now.', back: 'not better in a week' },
  { id: 'period', n: 'Period pain', w: 'menstrual cramps menses', minAge: 10, pregRefer: 1, meds: ['para', 'ibu'], flags: ['Period is late, or could be pregnant', 'Very heavy bleeding, or bleeding between periods', 'Unusual discharge or fever', 'Pain is new after years without it, or is getting worse'], adv: 'A warm cloth on the lower belly can help.', back: 'painkillers do not control it' },
  { id: 'tooth', n: 'Toothache', w: 'tooth teeth gum dental', minAge: 2, meds: ['para', 'ibu'], flags: ['Swelling of the face, jaw or neck, or fever', 'Trouble opening the mouth or swallowing'], adv: 'This only eases the pain. A dentist needs to treat the cause.', back: 'see a dentist in any case, within a few days' },
  { id: 'cold', n: 'Cold, blocked or runny nose', w: 'catarrh flu sneezing nose congestion', minAge: .25, meds: ['para', 'sal', 'dec'], flags: ['High fever, or ill for more than 10 days', 'Severe face pain or ear discharge'], adv: 'Antibiotics do not help a cold. Rest and warm drinks.', back: 'not better in 10 days' },
  { id: 'cough', n: 'Cough', w: 'phlegm chest dry chesty', minAge: 2, meds: ['lin', 'gua', 'dex'], flags: ['Coughing blood', 'Cough for 2 weeks or more: needs a TB test', 'Weight loss or night sweats', 'Wheezing, fast breathing or high fever', 'Contact with someone who has TB'], adv: 'Warm drinks. Honey can help from age 1.', back: 'it reaches 2 weeks, or breathing gets harder' },
  { id: 'throat', n: 'Sore throat', w: 'throat pain swallowing tonsil', minAge: 2, meds: ['para', 'ibu', 'ben'], flags: ['Cannot swallow liquids, or is drooling', 'Lasted more than 7 days', 'High fever, or a rash', 'Takes carbimazole or another medicine that lowers immunity'], adv: 'Most sore throats clear without antibiotics.', back: 'not better in 7 days' },
  { id: 'diar', n: 'Diarrhoea', w: 'running stomach loose stool watery purging', minAge: 1, pregRefer: 1, meds: ['ors', 'zinc', 'lop'], flags: ['Blood or mucus in the stool', 'High fever', 'Dry mouth, sunken eyes, or little or no urine', 'Large amounts of rice-water stool: possible cholera', 'Severe belly pain', 'More than 3 days in an adult, or 1 day in a child under 5', 'Started after antibiotics'], adv: 'Keep drinking and eating. Keep breastfeeding. Wash hands with soap.', back: 'not better in 2 days, or sooner for a child or an older person' },
  { id: 'const', n: 'Constipation', w: 'hard stool cannot toilet', minAge: 1, meds: ['lac', 'sen', 'bis'], flags: ['Blood in the stool', 'Swollen belly with vomiting, or cannot pass gas', 'Severe belly pain', 'Weight loss', 'Change in bowel habit for more than 2 weeks', 'Has already tried a laxative without result'], adv: 'More water, fruit, vegetables and movement.', back: 'no result in a few days' },
  { id: 'indig', n: 'Indigestion or heartburn', w: 'stomach upset burning acid reflux ulcer bloating', minAge: 12, meds: ['alg', 'ant', 'ome'], flags: ['Vomiting blood, or black stools', 'Trouble or pain when swallowing', 'Weight loss, or vomiting that keeps coming back', 'New symptoms at age 55 or over', 'Pain spreading to the arm, neck or jaw, or with sweating', 'Takes aspirin, ibuprofen or diclofenac often'], adv: 'Smaller meals. Avoid late meals, alcohol and spicy food that sets it off.', back: 'not better in 2 weeks, or it keeps coming back' },
  { id: 'allergy', n: 'Allergy, hives or itching', w: 'rash itch hay fever sneezing skin reaction', minAge: 1, meds: ['cet', 'lor', 'chl', 'cal'], flags: ['Started soon after a new medicine', 'Blisters, peeling skin or sores in the mouth', 'Fever with the rash', 'Rash covers most of the body', 'Yellow eyes'], adv: 'Find and avoid the cause.', back: 'not better in 3 days' },
  { id: 'bite', n: 'Insect bite or sting', w: 'mosquito bee wasp swelling', minAge: 1, meds: ['cal', 'cet', 'chl', 'hyd'], flags: ['Bite from a snake, scorpion, dog or other animal', 'Spreading redness, pus or fever', 'Sting inside the mouth or throat', 'Had a serious reaction to a sting before'], adv: 'Wash it. A cold cloth eases swelling.', back: 'worse, or not better in 3 days' },
  { id: 'fungal', n: "Ringworm or athlete's foot", w: 'fungus skin rash itchy foot groin', minAge: 1, meds: ['clo', 'mic', 'ter'], flags: ['On the scalp or nails', 'Large areas, or keeps coming back', 'Broken, weeping or infected skin', 'Has diabetes and it is on the foot'], adv: 'Keep the skin clean and dry. Do not share towels.', back: 'not better in 2 weeks' },
  { id: 'thrush', n: 'Vaginal thrush', w: 'candidiasis white discharge itching women', minAge: 16, maxAge: 60, pregRefer: 1, bfRefer: 1, meds: ['vag'], flags: ['First time, never confirmed by a clinician', 'More than 2 times in 6 months', 'Smelly, green or bloody discharge', 'Sores, blisters, or lower belly pain', 'Fever, or pain passing urine', 'Possible contact with an infection through sex'], adv: 'Avoid scented soap and douching.', back: 'not better in 7 days' },
  { id: 'piles', n: 'Piles (haemorrhoids)', w: 'kooko haemorrhoids anus itching swelling', minAge: 18, meds: ['pil', 'lac'], flags: ['Blood mixed in the stool, or heavy bleeding', 'Bleeding that no clinician has checked', 'Severe pain, or a hard lump', 'Weight loss or a change in bowel habit', 'Lasted more than 7 days despite treatment'], adv: 'More water and fibre. Do not strain.', back: 'not better in 7 days' },
  { id: 'worms', n: 'Worms', w: 'deworm itchy bottom threadworm', minAge: 2, pregRefer: 1, meds: ['meb', 'alb'], flags: ['Severe belly pain, swollen belly or vomiting', 'Blood in the stool', 'Very pale or losing weight', 'Has had fits, or worms seen under the skin'], adv: 'Wash hands, keep nails short, wash fruit and vegetables.', back: 'signs return after 2 weeks' },
  { id: 'mouth', n: 'Mouth ulcer', w: 'sore mouth tongue', minAge: 12, meds: ['chx', 'ben'], flags: ['Ulcer for more than 3 weeks', 'Many ulcers, or fever', 'White patches that do not wipe off', 'Started after a new medicine'], adv: 'Use a soft toothbrush. Avoid sharp or spicy food.', back: 'not healed in 2 weeks' }
];
const ageText = a => a < 1 ? `${Math.round(a * 12)} months` : `${a} year${a === 1 ? '' : 's'}`;
const Guide = {
  find: q => { const w = q.toLowerCase().split(/\s+/).filter(Boolean); return GUIDE.filter(g => w.every(x => `${g.n} ${g.w}`.toLowerCase().includes(x))); },
  // p: {age (years), preg: 'none'|'preg'|'bf', conds: [], flags: [text], test: 'none'|'pos'|'neg'}
  check(g, p) {
    const refer = [...p.flags];
    if (p.age < Math.max(.25, g.minAge)) refer.push(`Under ${ageText(Math.max(.25, g.minAge))} old`); if (g.maxAge && p.age > g.maxAge) refer.push(`Over ${g.maxAge} years old`);
    if (g.pregRefer && p.preg === 'preg') refer.push('Pregnant, or might be'); if (g.bfRefer && p.preg === 'bf') refer.push('Breastfeeding');
    if (g.id === 'head' && p.preg === 'preg') refer.push('Headache in pregnancy: blood pressure must be checked');
    if (g.id === 'indig' && p.age >= 55) refer.push('Aged 55 or over');
    if (g.test && p.test === 'pos' && p.age < .5) refer.push('Malaria in a baby under 6 months');
    if (refer.length) return { refer: [...new Set(refer)], meds: [] };
    const stock = Core.products();
    return { refer: [], meds: g.meds.filter(k => !g.test || (k === 'rdt' ? p.test === 'none' : k === 'al' || k === 'asaq' ? p.test === 'pos' : true)).map(k => {
      const m = M[k], no = [], ask = [];
      if (p.age < m.min) no.push(`Not under ${ageText(m.min)}`); if (m.max && p.age > m.max) no.push(`For children up to ${m.max} years`);
      if (p.preg === 'preg') { if (m.preg === 'no') no.push('Not in pregnancy'); if (m.preg === 'ask') ask.push('Pregnancy'); }
      if (p.preg === 'bf') { if (m.bf === 'no') no.push('Not when breastfeeding'); if (m.bf === 'ask') ask.push('Breastfeeding'); }
      for (const c of p.conds) { if (m.no?.includes(c)) no.push(CONDS[c]); else if (m.ask?.includes(c) || c === 'other') ask.push(CONDS[c]); }
      const small = f => m.tab && p.age < m.tab && /tablet|capsule/i.test(f || 'Tablet') && !/dispersible/i.test(f || '');
      const fit = stock.filter(x => (m.re.test((x.generic || '').trim()) || m.re.test(x.name.trim())) && (!m.form || m.form.test(x.form || x.unit || '')) && !['POM', 'CD'].includes(x.class));
      return { k, m, no, ask: [...new Set(ask)], young: fit.length && fit.every(x => small(x.form || x.unit)) ? `Tablets are not for under ${m.tab} years. Use a liquid` : '', products: no.length ? [] : fit.filter(x => x.sellable > 0 && !small(x.form || x.unit)), out: fit.length > 0 };
    }) };
  },
  rules() { // printable, for the pharmacist to review
    const rows = []; const c = a => a.map(x => CONDS[x].split(',')[0].toLowerCase()).join('; ');
    rows.push(['Every complaint', 'Refer: ' + DANGER.join('; ') + '; under 3 months old', '']);
    GUIDE.forEach(g => { rows.push([g.n, 'Refer: ' + [...g.flags, `under ${ageText(g.minAge)}`, ...(g.maxAge ? [`over ${g.maxAge}`] : []), ...(g.pregRefer ? ['pregnant'] : []), ...(g.bfRefer ? ['breastfeeding'] : []), ...(g.id === 'indig' ? ['aged 55 or over'] : []), ...(g.id === 'head' ? ['pregnant'] : [])].join('; '), g.meds.map(k => M[k].n).join(', ')]); });
    Object.values(M).forEach(m => rows.push([m.n, [m.min ? `From ${ageText(m.min)}` : '', m.max ? `up to ${m.max} years` : '', m.tab ? `tablets from ${m.tab} years` : '', m.preg === 'no' ? 'not in pregnancy' : m.preg === 'ask' ? 'pregnancy: pharmacist decides' : '', m.bf === 'no' ? 'not when breastfeeding' : m.bf === 'ask' ? 'breastfeeding: pharmacist decides' : '', m.no?.length ? 'avoid: ' + c(m.no) : '', m.ask?.length ? 'pharmacist decides: ' + c(m.ask) : ''].filter(Boolean).join('; '), m.t || '']));
    rows.push(['Sources', 'Ghana Standard Treatment Guidelines, 7th edition, 2017; Guidelines for Case Management of Malaria in Ghana, 3rd edition, 2014; NHS Pharmacy First Scotland guidance, April 2024; NHS Dorset self care and over-the-counter quick reference guide, 2024. Some limits are stricter than these sources, and some come from general pharmacy practice.', 'Check against the latest Ghana guidelines.']);
    return { cols: [['Complaint or medicine', 't'], ['Rule', 't'], ['Suggests or advises', 't']], rows };
  }
};
