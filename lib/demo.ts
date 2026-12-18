/** Sample (fictional) staff used by the seed script and the demo user switcher. */
export interface DemoPerson {
  key: string;
  name: string;
  role: "clinician" | "primary_verifier" | "final_verifier" | "admin";
  grade?: string;
  esr?: string;
  title?: string;
}

export const DEMO_PEOPLE: DemoPerson[] = [
  { key: "maya.patel", name: "Dr Maya Patel", role: "clinician", grade: "ST6", esr: "28106022" },
  { key: "ben.carter", name: "Dr Ben Carter", role: "clinician", grade: "Consultant", esr: "10675613" },
  { key: "aisha.bello", name: "Dr Aisha Bello", role: "clinician", grade: "SAS", esr: "23542852" },
  { key: "owen.price", name: "Dr Owen Price", role: "clinician", grade: "Consultant", esr: "31104568" },
  { key: "lucy.hart", name: "Dr Lucy Hart", role: "clinician", grade: "ST7", esr: "26859358" },
  { key: "sam.ngata", name: "Dr Sam Ngata", role: "clinician", grade: "SAS", esr: "10677029" },
  { key: "tom.reid", name: "Dr Tom Reid", role: "clinician", grade: "Consultant", esr: "21717792" },
  { key: "sam.okafor", name: "Sam Okafor", role: "primary_verifier", title: "Rota coordinator" },
  { key: "rhian.hughes", name: "Dr Rhian Hughes", role: "final_verifier", title: "Clinical director" },
  { key: "chris.lowe", name: "Chris Lowe", role: "admin", title: "Medical staffing manager" },
];

/** The accounts shown in the demo switcher: one per role, as in the prototype. */
export const DEMO_SWITCHER = ["maya.patel", "sam.okafor", "rhian.hughes", "chris.lowe"];

export const demoEmail = (key: string, domain = process.env.SEED_EMAIL_DOMAIN || "example.com") => `${key}@${domain}`;
