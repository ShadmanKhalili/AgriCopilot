/** The eight divisions, and which districts belong to each. */

export const DIVISIONS = {
  dhaka: { bn: 'ঢাকা', en: 'Dhaka', districts: 'dhaka faridpur gazipur gopalganj kishoreganj madaripur manikganj munshiganj narayanganj narsingdi rajbari shariatpur tangail' },
  chattogram: { bn: 'চট্টগ্রাম', en: 'Chattogram', districts: 'bandarban brahmanbaria chandpur chattogram comilla coxsbazar feni khagrachhari lakshmipur noakhali rangamati' },
  khulna: { bn: 'খুলনা', en: 'Khulna', districts: 'bagerhat chuadanga jashore jhenaidah khulna kushtia magura meherpur narail satkhira' },
  rajshahi: { bn: 'রাজশাহী', en: 'Rajshahi', districts: 'bogura chapainawabganj joypurhat naogaon natore pabna rajshahi sirajganj' },
  barishal: { bn: 'বরিশাল', en: 'Barishal', districts: 'barguna barisal bhola jhalakathi patuakhali pirojpur' },
  rangpur: { bn: 'রংপুর', en: 'Rangpur', districts: 'dinajpur gaibandha kurigram lalmonirhat nilphamari panchagarh rangpur thakurgaon' },
  sylhet: { bn: 'সিলেট', en: 'Sylhet', districts: 'habiganj moulvibazar sunamganj sylhet' },
  mymensingh: { bn: 'ময়মনসিংহ', en: 'Mymensingh', districts: 'jamalpur mymensingh netrokona sherpur' },
} as const;

export type DivisionId = keyof typeof DIVISIONS;

export const DIVISION_IDS = Object.keys(DIVISIONS) as DivisionId[];

/** Other spellings of a district that older saved places may carry. */
const ALSO: Record<string, string> = {
  chittagong: 'chattogram',
  barishal: 'barisal',
  bogra: 'bogura',
  cumilla: 'comilla',
  jessore: 'jashore',
};

const DIVISION_OF = new Map<string, DivisionId>(
  DIVISION_IDS.flatMap((id) => DIVISIONS[id].districts.split(' ').map((d) => [d, id] as [string, DivisionId]))
);

/** The division of a district given by its id or English name ("coxsbazar", "Cox's Bazar"); null when unknown. */
export const divisionOfDistrict = (district: string | null | undefined): DivisionId | null => {
  const slug = (district ?? '').toLowerCase().replace(/[^a-z]/g, '');
  return DIVISION_OF.get(ALSO[slug] ?? slug) ?? null;
};
