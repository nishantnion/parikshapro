// Allow-list for users.state. Canonical spelling is the stored value — the profile
// endpoint validates against this and never stores free text. 28 states + 8 UTs.
const STATES = [
  'Andhra Pradesh', 'Arunachal Pradesh', 'Assam', 'Bihar', 'Chhattisgarh', 'Goa', 'Gujarat', 'Haryana',
  'Himachal Pradesh', 'Jharkhand', 'Karnataka', 'Kerala', 'Madhya Pradesh', 'Maharashtra', 'Manipur',
  'Meghalaya', 'Mizoram', 'Nagaland', 'Odisha', 'Punjab', 'Rajasthan', 'Sikkim', 'Tamil Nadu', 'Telangana',
  'Tripura', 'Uttar Pradesh', 'Uttarakhand', 'West Bengal',
];
const UNION_TERRITORIES = [
  'Andaman and Nicobar Islands', 'Chandigarh', 'Dadra and Nagar Haveli and Daman and Diu', 'Delhi',
  'Jammu and Kashmir', 'Ladakh', 'Lakshadweep', 'Puducherry',
];
const REGIONS = [...STATES, ...UNION_TERRITORIES].sort((a, b) => a.localeCompare(b));
const BY_LOWER = new Map(REGIONS.map(r => [r.toLowerCase(), r]));

// Returns the canonical spelling, or null when the input is not on the list.
const canonicalRegion = (v) => (typeof v === 'string' ? BY_LOWER.get(v.trim().replace(/\s+/g, ' ').toLowerCase()) || null : null);

module.exports = { REGIONS, canonicalRegion };
