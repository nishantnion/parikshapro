// Every owner-specific fact on the public legal pages lives in THIS file and nowhere else.
//
// `null` means "the owner has not given us this yet". The pages render a row only when its
// value is non-null, so nothing here is ever shown as a placeholder, and nothing fake is ever
// invented to fill a gap. `npm run check:legal` lists every field that is still null — run it
// before pointing a payment gateway reviewer or the Play Store at the site.
//
// effectiveDate is the "Last updated" date printed on every policy. Bump it (ISO yyyy-mm-dd)
// whenever the wording of a policy changes, not on every deploy.
export const BUSINESS = {
  legalName: 'Nion Group',
  brand: 'ParikshaPro',
  constitution: 'Sole proprietorship',
  proprietorName: 'Satish Kumar Sisodiya',
  supportEmail: 'nion.solution@gmail.com',
  supportPhone: '7900238869',
  address: 'House no. 595, Mohalla Lalua, Achnera, Agra 283101',
  jurisdictionCity: 'Agra',
  grievanceOfficer: { name: 'Pavan Kumar Sisodiya', email: 'nion.solution@gmail.com' },
  effectiveDate: '2026-10-05',
};
