export interface MedicalReference {
  organization: string
  title: string
  url: string
}

export interface TreatmentMedication {
  id: string
  name: string
  category: 'Topical OTC' | 'Cleanser' | 'Moisturizer' | 'Barrier' | 'Comfort' | 'Topical (Rx)'
  frequency: string
  purpose: string
  instructions: string[]
  precautions?: string
}

export interface DiseaseTreatmentPlan {
  disease: string
  headline: string
  summary: string
  medications: TreatmentMedication[]
  homeCare: string[]
  whenToSeeDoctor: string[]
  references: MedicalReference[]
  disclaimer: string
}

export const DISEASE_TREATMENT_DATABASE: Record<string, DiseaseTreatmentPlan> = {
  Acne: {
    disease: 'Acne',
    headline: 'First-Line OTC Care & Philippine Dermatological Guidance',
    summary:
      'Mild to moderate acne responds well to topical antibacterial cleansers and leave-on treatments widely available in Philippine pharmacies (Mercury Drug, Watsons).',
    medications: [
      {
        id: 'acne-bpo',
        name: 'Benzoyl Peroxide 2.5% – 5% (Benzac AC / PanOxyl)',
        category: 'Topical OTC',
        frequency: 'Once daily, preferably in the evening',
        purpose:
          'Kills acne-causing bacteria (C. acnes) and unclogs follicular openings. Available OTC at Mercury Drug & Watsons in Davao (Benzac AC 2.5% or 5%).',
        instructions: [
          'Wash face gently with a mild cleanser and pat completely dry.',
          'Apply a thin pea-sized film evenly across the affected areas.',
          'Allow 3–5 minutes to absorb, then follow with an oil-free moisturizer.'
        ],
        precautions:
          'May bleach colored fabrics and towels. If mild peeling occurs, reduce usage to every other day.'
      },
      {
        id: 'acne-sa',
        name: 'Salicylic Acid 0.5% – 2% (Celeteque / Neutrogena / Oxecure)',
        category: 'Cleanser',
        frequency: '1–2 times daily',
        purpose:
          'Oil-soluble beta-hydroxy acid that penetrates pores to dissolve sebum and dead skin cells. Available OTC at Davao drugstores.',
        instructions: [
          'Lather gently onto damp skin for 30–60 seconds to allow active contact.',
          'Rinse thoroughly with lukewarm water.',
          'Avoid concurrent use of abrasive physical scrubs.'
        ],
        precautions:
          'Can cause slight dryness. Pair with a lightweight, non-comedogenic moisturizer.'
      },
      {
        id: 'acne-patches-zinc',
        name: 'Hydrocolloid Acne Patches (Luxe Organix / Derma Angel)',
        category: 'Barrier',
        frequency: 'Apply directly to active pimple; leave on 6–8 hours or overnight',
        purpose:
          'Protects inflamed spots from environmental bacteria and finger picking while absorbing pus. Available OTC at Watsons and Mercury Drug.',
        instructions: [
          'Cleanse skin and ensure the blemish is completely dry without creams.',
          'Apply patch centered over the pimple and press gently for 5 seconds.',
          'Replace when patch turns opaque white.'
        ],
        precautions:
          'Note on Retinoids: Adapalene (Differin) requires a doctor’s prescription (Rx) in the Philippines. Consult your dermatologist for prescription retinoids.'
      }
    ],
    homeCare: [
      'Wash affected areas no more than twice daily and immediately after sweating.',
      'Use only products labeled non-comedogenic, oil-free, or fragrance-free (e.g. Celeteque, Cetaphil).',
      'Avoid popping, squeezing, or picking lesions to prevent bacterial spread and permanent dark spots (PIH).',
      'Change pillowcases frequently and disinfect personal smartphone screens regularly.'
    ],
    whenToSeeDoctor: [
      'Development of deep, tender nodules or fluid-filled cystic lesions.',
      'Acne fails to show noticeable improvement after 8–12 weeks of consistent OTC treatment.',
      'Lesions leave depressed pitting, raised scars, or persistent dark spots (hyperpigmentation).',
      'The condition causes substantial emotional distress or pain.'
    ],
    references: [
      {
        organization: 'American Academy of Dermatology (AAD)',
        title: 'Acne Clinical Guidelines & Evidence-Based Treatments',
        url: 'https://www.aad.org/public/diseases/acne'
      },
      {
        organization: 'Mayo Clinic',
        title: 'Acne: Symptoms, Causes, and Clinical Interventions',
        url: 'https://www.mayoclinic.org/diseases-conditions/acne/diagnosis-treatment/drc-20368048'
      }
    ],
    disclaimer:
      'This guidance covers standard over-the-counter and self-care recommendations based on dermatological guidelines and Philippine drugstore availability (Mercury Drug, Watsons). Severe or cystic acne requires evaluation and prescription therapy by a licensed dermatologist.'
  },

  Eczema: {
    disease: 'Eczema',
    headline: 'Barrier Repair, Flare Control & Anti-Itch Care',
    summary:
      'Effective eczema management centers on lipid barrier replenishment, prompt calming of acute inflammatory flares, and diligent trigger avoidance with pharmacy-accessible emollient creams in the Philippines.',
    medications: [
      {
        id: 'eczema-hc',
        name: 'Hydrocortisone 1% Cream (DermAid / H-Cort / Generic)',
        category: 'Topical OTC',
        frequency: '1–2 times daily for up to 7 consecutive days',
        purpose:
          'Temporarily suppresses local inflammation, redness, and severe itching during active flares. Available OTC/pharmacist counter at Mercury Drug and Watsons in Davao.',
        instructions: [
          'Apply a thin layer strictly to the active red, itchy patches.',
          'Gently smooth in until invisible; do not vigorously rub.',
          'Discontinue once the acute flare resolves, switching to barrier moisturizers.'
        ],
        precautions:
          'Do not apply on open broken wounds or around the eyes unless specifically directed by your doctor. Limit continuous use to 7 days.'
      },
      {
        id: 'eczema-ceramide',
        name: 'Ceramide Barrier Cream (Physiogel / Cetaphil PRO AD / CeraVe)',
        category: 'Barrier',
        frequency: 'At least 2–3 times daily and after bathing',
        purpose:
          'Replenishes essential epidermal ceramides and fatty acids to seal micro-cracks and lock in moisture. Available across Davao pharmacies.',
        instructions: [
          'Practice "Soak and Seal": Apply generously within 3 minutes of finishing a lukewarm shower.',
          'Smooth down in the direction of hair growth without excessive friction.',
          'Thick ointments or creams provide significantly superior barrier support compared to watery lotions.'
        ],
        precautions:
          'Choose formulations free from fragrances, parabens, and essential oils to minimize contact sensitization.'
      },
      {
        id: 'eczema-oatmeal',
        name: 'Colloidal Oatmeal Emollient (Aveeno Dermexa / Daily Moisturizing)',
        category: 'Comfort',
        frequency: 'As needed during itchy episodes',
        purpose:
          'Contains avenanthramides with natural anti-irritant and skin-soothing properties. Readily available in Watsons and Mercury Drug.',
        instructions: [
          'Apply smoothly over dry, itchy skin patches as often as needed.',
          'Can be used alongside prescribed barrier therapies.',
          'Pat dry after bathing and immediately apply to trap hydration.'
        ],
        precautions: 'Keep bath water lukewarm rather than steaming hot to prevent barrier drying.'
      }
    ],
    homeCare: [
      'Keep showers and baths lukewarm and limited to 5–10 minutes.',
      'Use mild, soap-free synthetic cleanser bars or washes (syndets like Cetaphil or Physiogel) rather than harsh alkaline soaps.',
      'Wear loose, breathable 100% cotton garments suited for Davao’s humid climate; avoid wool and synthetic fabrics.',
      'Keep fingernails clipped smooth to prevent nocturnal skin tears from involuntary scratching.'
    ],
    whenToSeeDoctor: [
      'Skin develops yellow honey-colored crusts, weeping fluid, or red streaks (signs of bacterial infection).',
      'Itch is severe enough to consistently interfere with sleep or normal activities.',
      'Flares fail to stabilize after one week of OTC hydrocortisone and dedicated moisturizing.',
      'Sudden rapid outbreak of painful fluid blisters (potential viral complication requiring urgent care).'
    ],
    references: [
      {
        organization: 'American Academy of Dermatology (AAD)',
        title: 'Atopic Dermatitis Patient Care Guidelines & Triggers',
        url: 'https://www.aad.org/public/diseases/eczema/types/atopic-dermatitis'
      },
      {
        organization: 'Mayo Clinic',
        title: 'Atopic Dermatitis (Eczema) Care, Moisturizing, & Therapies',
        url: 'https://www.mayoclinic.org/diseases-conditions/atopic-dermatitis-eczema/diagnosis-treatment/drc-20353279'
      }
    ],
    disclaimer:
      'Educational guidelines for supportive relief and barrier maintenance. A dermatologist can prescribe targeted non-steroidal topicals (calcineurin inhibitors) or oral medications for persistent atopic dermatitis.'
  },

  Herpes: {
    disease: 'Herpes',
    headline: 'Outbreak Management, Comfort & Transmission Prevention',
    summary:
      'Supportive barrier protection and antiseptic care reduce discomfort and secondary infection, while prescription antivirals (Acyclovir/Valacyclovir) shorten outbreak duration.',
    medications: [
      {
        id: 'herpes-petrolatum',
        name: 'White Petrolatum (Pure Petroleum Jelly / Vaseline)',
        category: 'Barrier',
        frequency: 'Apply thin layer 2–3 times daily',
        purpose:
          'Maintains lesion hydration, prevents painful cracking or premature scab tearing, and guards against secondary bacteria. Available OTC in all Davao pharmacies.',
        instructions: [
          'Dab lightly over crusting blisters with a disposable clean cotton swab.',
          'Do not double-dip used applicators into the product container.'
        ],
        precautions: 'Ensure the area is clean before applying. Do not pick or peel forming crusts.'
      },
      {
        id: 'herpes-betadine',
        name: 'Povidone-Iodine 10% Antiseptic (Betadine Antiseptic / Paint)',
        category: 'Topical OTC',
        frequency: 'Dab gently 1–2 times daily on burst or crusting sores',
        purpose:
          'Broad-spectrum topical antiseptic to prevent secondary bacterial infection on open blisters. Available OTC at Mercury Drug & Watsons in Davao.',
        instructions: [
          'Dab pinpoint dot with a sterile cotton applicator onto the lesion.',
          'Allow to dry naturally; wash hands thoroughly after application.'
        ],
        precautions:
          'Do not ingest. Avoid using if you have known iodine allergy or thyroid disorders without doctor advice.'
      },
      {
        id: 'herpes-acyclovir',
        name: 'Acyclovir 5% Cream (Virest / Zovirax) [Rx Required]',
        category: 'Topical (Rx)',
        frequency: '5 times daily at early prodromal stage (Prescription Required)',
        purpose:
          'Targeted antiviral that inhibits HSV viral replication and speeds healing. Available at Mercury Drug and Watsons in Davao upon presenting a valid doctor’s prescription.',
        instructions: [
          'Best applied at the earliest sensation of tingling or burning before blisters burst.',
          'Use a cotton applicator to dab cream onto the lesion.',
          'Consult your dermatologist on DermAssist to obtain an official prescription (Rx).'
        ],
        precautions:
          'Prescription medication in the Philippines. For external lip and skin use only; do not apply in or near the eyes.'
      }
    ],
    homeCare: [
      'Apply a cool, clean damp compress wrapped in a towel for 5–10 minutes to soothe throbbing pain.',
      'Never pick, pop, or scratch fluid-filled blisters to avoid auto-inoculation and delayed healing.',
      'Do not share drinking glasses, lip balms, utensils, or towels during an active outbreak.',
      'Wash hands diligently before touching the face, eyes, or other household members.',
      'Avoid close skin-to-skin contact (such as kissing) with infants or immunocompromised persons until scabs completely detach.'
    ],
    whenToSeeDoctor: [
      'Blisters or pain develop near the eye, forehead, or tip of the nose (urgent ophthalmology evaluation required).',
      'Outbreaks recur frequently (e.g., more than 4–6 times per year), warranting prescription oral antiviral suppression.',
      'Lesions fail to heal within 15 days, or are accompanied by high fever and widespread body aches.',
      'Patient is pregnant or has an immunocompromised medical condition.'
    ],
    references: [
      {
        organization: 'American Academy of Dermatology (AAD)',
        title: 'Cold Sores & Herpes Simplex: Evidence-Based Self-Care',
        url: 'https://www.aad.org/public/diseases/a-z/cold-sores-treatment'
      },
      {
        organization: 'Mayo Clinic',
        title: 'Cold Sores & Herpes Simplex Virus: Management & Prevention',
        url: 'https://www.mayoclinic.org/diseases-conditions/cold-sore/diagnosis-treatment/drc-20371023'
      }
    ],
    disclaimer:
      'Topical OTC measures support symptom relief and healing time. Under Philippine FDA regulations, topical Acyclovir and oral antivirals (e.g. Valacyclovir) require an official prescription from a licensed physician.'
  },

  Clear: {
    disease: 'Clear',
    headline: 'Preventative Daily Skincare & Barrier Preservation',
    summary:
      'Healthy skin barrier preservation requires consistent daily photoprotection in the tropical Philippine climate, gentle cleansing, and balanced hydration.',
    medications: [
      {
        id: 'clear-sunscreen',
        name: 'Broad-Spectrum Sunscreen (SPF 30+ / SPF 50+)',
        category: 'Barrier',
        frequency: 'Daily every morning, reapply every 2 hours outdoors',
        purpose:
          'Protects against intense tropical UVA/UVB radiation, photoaging, and cellular damage. Available OTC in all Davao pharmacies and stores.',
        instructions: [
          'Apply approximately two finger lengths to face and neck 15 minutes before sun exposure.',
          'Reapply after swimming, heavy sweating, or towel drying.'
        ]
      },
      {
        id: 'clear-moisturizer',
        name: 'Hydrating Daily Moisturizer (Celeteque / Cetaphil / CeraVe)',
        category: 'Moisturizer',
        frequency: '1–2 times daily',
        purpose: 'Supports natural skin barrier lipids and prevents trans-epidermal moisture loss.',
        instructions: ['Apply smoothly after cleansing to seal in optimal hydration.']
      }
    ],
    homeCare: [
      'Cleanse once or twice daily with a balanced, gentle pH-neutral cleanser.',
      'Stay well hydrated in Davao’s warm climate and maintain a nutrient-rich, balanced diet.',
      'Perform monthly self-examinations to notice any new, changing, or atypical skin spots.'
    ],
    whenToSeeDoctor: [
      'Any skin spot exhibits ABCDE changes (Asymmetry, Border irregularity, Color changes, Diameter > 6mm, or Evolving appearance).',
      'Unexplained persistent itching, bleeding, or non-healing sores.'
    ],
    references: [
      {
        organization: 'American Academy of Dermatology (AAD)',
        title: 'Skin Care Basics & Sun Protection Guidelines',
        url: 'https://www.aad.org/public/everyday-care/skin-care-basics'
      }
    ],
    disclaimer:
      'Maintaining skin health involves daily photoprotection and routine skin surveillance. Schedule regular checkups with a board-certified dermatologist for comprehensive full-body checks.'
  },

  OutOfScope: {
    disease: 'OutOfScope',
    headline: 'Clinical Advisory & Evaluation Guidance',
    summary:
      'This scan detected morphological patterns outside our 3 primary focus conditions (Acne, Eczema, Herpes). It may represent other common dermatological conditions such as Psoriasis, Ringworm (Tinea), Vitiligo, Rosacea, or Hives.',
    medications: [],
    homeCare: [
      'Avoid applying unverified over-the-counter acne washes or high-potency steroid creams, which may exacerbate fungal or vascular conditions.',
      'Keep the affected area clean, dry, and protected from mechanical friction.',
      'Document any visible changes in lesion border, color, or texture to share with your physician.'
    ],
    whenToSeeDoctor: [
      'Schedule an in-person or teleconsultation with a dermatologist for definitive diagnostic examination.',
      'Seek prompt care if the rash is rapidly spreading, warm to the touch, or accompanied by fever.'
    ],
    references: [
      {
        organization: 'American Academy of Dermatology (AAD)',
        title: 'Dermatological Conditions & Specialized Care',
        url: 'https://www.aad.org/public/diseases'
      },
      {
        organization: 'Mayo Clinic',
        title: 'Skin Conditions & Specialty Dermatology Care',
        url: 'https://www.mayoclinic.org/departments-centers/dermatology'
      }
    ],
    disclaimer:
      'Because many skin conditions share similar visual presentations, medical confirmation by a licensed dermatologist is strongly recommended before starting active medications.'
  },

  Inconclusive: {
    disease: 'Inconclusive',
    headline: 'Clinical Advisory & Clarification Guidance',
    summary:
      'The automated analysis could not decisively classify this scan with clinical certainty. This may be due to lighting variation, mixed lesion characteristics, or an atypical presentation.',
    medications: [],
    homeCare: [
      'Retake the skin scan under clear, even, natural room lighting without flash glare.',
      'Avoid applying medicated ointments immediately prior to photographing the skin.',
      'Monitor the skin area for changing symptoms such as localized pain, scaling, or expansion.'
    ],
    whenToSeeDoctor: [
      'Book a clinical consultation with a licensed dermatologist for direct visual and dermoscopic examination.',
      'Consult a doctor promptly if experiencing intense discomfort, open bleeding, or swelling.'
    ],
    references: [
      {
        organization: 'American Academy of Dermatology (AAD)',
        title: 'When to Consult a Board-Certified Dermatologist',
        url: 'https://www.aad.org/public/everyday-care/skin-care-basics/care/dermatologist'
      }
    ],
    disclaimer:
      'Automated triage tools are aids, not standalone diagnostic devices. An in-person clinical exam provides the most reliable medical assessment.'
  }
}

export const useDiseaseTreatments = () => {
  const getTreatmentPlan = (diseaseName?: string | null): DiseaseTreatmentPlan => {
    if (!diseaseName) return DISEASE_TREATMENT_DATABASE['Inconclusive']
    const normalized = diseaseName.trim()
    if (DISEASE_TREATMENT_DATABASE[normalized]) {
      return DISEASE_TREATMENT_DATABASE[normalized]
    }
    // Check common aliases
    const lower = normalized.toLowerCase()
    if (lower.includes('acne')) return DISEASE_TREATMENT_DATABASE['Acne']
    if (lower.includes('eczema')) return DISEASE_TREATMENT_DATABASE['Eczema']
    if (lower.includes('herpes')) return DISEASE_TREATMENT_DATABASE['Herpes']
    if (lower.includes('clear') || lower.includes('healthy') || lower.includes('no skin disease')) {
      return DISEASE_TREATMENT_DATABASE['Clear']
    }
    if (lower.includes('outofscope') || lower.includes('scope') || lower.includes('non-skin')) {
      return DISEASE_TREATMENT_DATABASE['OutOfScope']
    }
    return DISEASE_TREATMENT_DATABASE['Inconclusive']
  }

  return {
    DISEASE_TREATMENT_DATABASE,
    getTreatmentPlan
  }
}
