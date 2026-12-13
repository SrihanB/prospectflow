/**
 * DemoData.gs
 * Synthetic, clearly fictional demo data. Every company, person and address is invented;
 * all domains use the reserved ".example" TLD (RFC 2606), which can never receive mail.
 *
 * Each record exists to exercise a specific path - see the "why" column in
 * docs/TESTING.md for the full matrix.
 */

const DEMO_RAW_HEADERS = Object.freeze([
  'Company', 'Website', 'Industry', 'Short Description', 'Company City', 'Company State', 'Company Country',
  '# Employees', 'Latest Funding', 'First Name', 'Last Name', 'Title', 'Email', 'Data Origin',
]);

/** [company, website, industry, description, city, state, country, employees, funding, first, last, title, email] */
function demoRawRows_() {
  const S = 'Synthetic';
  return [
    ['BrightLoop Analytics', 'https://brightloop.example', 'SaaS', 'BrightLoop builds product analytics dashboards for mobile game studios.', 'New York', 'NY', 'United States', 42, 'Seed', 'Maya', 'Chen', 'Co-Founder & CEO', 'maya@brightloop.example', S],
    ['Fernway Commerce', 'https://www.fernway.example', 'E-commerce', 'Fernway runs a direct-to-consumer marketplace for refurbished outdoor gear.', 'Austin', 'TX', 'United States', 18, 'Pre-Seed', 'Jordan', 'Ellis', 'Founder', 'jordan@fernway.example', S],
    ['Granite Peak Defense', 'https://granitepeak.example', 'Defense', 'Granite Peak supplies ruggedized communications hardware to government buyers.', 'Boston', 'MA', 'United States', 150, 'Series B', 'Victor', 'Hale', 'VP Marketing', 'victor.hale@granitepeak.example', S],
    ['Quillstack', 'https://quillstack.example', 'EdTech', 'Quillstack offers writing-feedback software for community colleges.', 'Boston', 'MA', 'United States', 27, 'Seed', 'Sofia', 'Marquez', 'Head of Growth', 'sofia@quillstack.example', S],
    ['Kitebird', 'https://kitebird.example', '', '', 'Boston', 'MA', 'United States', 15, '', 'Owen', 'Price', 'Founder', 'owen@kitebird.example', S],
    ['Parcelwise', 'https://parcelwise.example', 'SaaS', 'Parcelwise helps small online retailers compare shipping rates and print labels.', 'Toronto', 'ON', 'Canada', 64, 'Series A', 'Ethan', 'Brooks', 'VP of Marketing', 'ethan.brooks@parcelwise.example', S],
    ['BrightLoop Analytics', 'https://brightloop.example', 'SaaS', 'BrightLoop builds product analytics dashboards for mobile game studios.', 'New York', 'NY', 'United States', 42, 'Seed', 'Maya', 'Chen', 'Co-Founder & CEO', 'maya@brightloop.example', S],
    ['Tandem Pantry', 'https://tandempantry.example', 'Consumer', 'Tandem Pantry sells meal-kit subscriptions built around shared cooking for couples.', 'New York', 'NY', 'United States', 12, 'Seed', 'Aisha', 'Rahman', 'CEO', 'aisha@tandempantry.example', S],
    ['Meridian Health Systems', 'https://meridianhealth.example', 'Health Tech', 'Meridian operates hospital scheduling software across several regional health networks.', 'Chicago', 'IL', 'United States', 4200, 'Public', 'Laura', 'Benton', 'CMO', 'lbenton@meridianhealth.example', S],
    ['Orbital Thread', 'https://orbitalthread.example', 'SaaS', 'Orbital Thread makes inventory forecasting tools for independent apparel brands.', 'San Francisco', 'CA', 'United States', 25, 'Seed', '', '', 'Founder', '', S],
    ['Coralbyte Health', 'https://coralbyte.example', 'Health Tech', 'Coralbyte provides appointment reminder software for independent dental clinics.', 'San Francisco', 'CA', 'United States', 35, 'Seed', 'Liam', 'Foster', 'CTO', 'liam@coralbyte.example', S],
    ['', 'https://nowhere.example', 'SaaS', 'Row with no company name - should be rejected.', 'Austin', 'TX', 'United States', 10, 'Seed', 'Test', 'Person', 'CEO', 'test@nowhere.example', S],
    ['Ledgerly', 'https://ledgerly.example', 'Fintech', 'Ledgerly automates bookkeeping categorization for freelancers.', 'Remote', '', 'United States', 22, 'Pre-Seed', 'Grace', 'Kim', 'Co-Founder', 'grace@ledgerly.example', S],
    ['Brightside Marketing Agency', 'https://brightside.example', 'Marketing Agency', 'Brightside is a full-service marketing agency for consumer brands.', 'New York', 'NY', 'United States', 25, 'Bootstrapped', 'Chloe', 'Nguyen', 'Founder', 'chloe@brightside.example', S],
    ['Fernway Commerce Inc.', 'http://www.fernway.example/about', 'E-commerce', 'Fernway runs a direct-to-consumer marketplace for refurbished outdoor gear.', 'Austin', 'TX', 'United States', 18, 'Pre-Seed', 'Jordan', 'Ellis', 'Founder', 'JORDAN@FERNWAY.EXAMPLE', S],
    ['Sprout & Sill', 'https://sproutandsill.example', 'E-commerce', 'Sprout & Sill sells houseplants and planters online with care guides.', 'Brooklyn', 'New York', 'United States', 9, 'Seed', 'Noah', 'Patel', 'Founder', 'noah@sproutandsill.example', S],
    ['Tidewater Labs', 'https://tidewater.example', 'SaaS', 'Tidewater Labs builds scheduling software for marine repair shops.', 'Boston', 'MA', 'United States', 19, 'Seed', 'Isla', 'Moreau', 'CEO', 'isla-at-tidewater.example', S],
    ['Halcyon Freight', 'https://halcyonfreight.example', 'Logistics', 'Halcyon Freight runs regional trucking and warehousing services.', 'Denver', 'CO', 'United States', 300, 'Series C', 'Mark', 'Doyle', 'Operations Manager', 'mark.doyle@halcyonfreight.example', S],
    ['Gridnote', 'https://gridnote.example', 'SaaS', 'Gridnote is a shared spreadsheet-style planner for construction project teams.', 'Austin', 'TX', 'United States', 55, 'Series A', 'Hannah', 'Weiss', 'COO', 'hannah@gridnote.example', S],
    // A second export pasted underneath, including its header row (must be skipped, not imported).
    ['Company', 'Website', 'Industry', 'Short Description', 'Company City', 'Company State', 'Company Country', '# Employees', 'Latest Funding', 'First Name', 'Last Name', 'Title', 'Email', 'Data Origin'],
    ['Lumen Ledger', 'https://lumenledger.example', 'Fintech', 'Lumen Ledger provides cash-flow forecasting for restaurant groups.', 'New York', 'NY', 'United States', 30, 'Seed', 'Priya', 'Natarajan', 'CEO', 'priya@lumenledger.example', S],
    ['Quillstack', 'https://quillstack.example', 'EdTech', 'Quillstack offers writing-feedback software for community colleges.', 'Boston', 'MA', 'United States', 27, 'Seed', 'Ben', 'Adler', 'CTO', 'ben@quillstack.example', S],
    ['Solstice Wellness', 'https://solsticewellness.example', 'Consumer', 'Solstice Wellness sells guided stretching programs through a mobile app.', 'Miami', 'FL', 'United States', 80, 'Series B', 'Rosa', 'Delgado', 'Marketing Coordinator', 'rosa@solsticewellness.example', S],
    ['Mapleforge Learning', 'https://mapleforge.example', 'EdTech', 'Mapleforge creates beginner coding courses for high school teachers.', 'Toronto', 'ON', 'Canada', 30, 'Bootstrapped', 'Omar', 'Haddad', 'Head of Marketing', 'omar@mapleforge.example', S],
    ['Copperleaf AI', 'https://copperleaf.example', 'SaaS', 'Copperleaf AI summarizes customer support tickets for small help desks.', 'Chicago', 'IL', 'United States', 'lots', 'Seed', 'Felix', 'Wang', 'CEO', 'felix@copperleaf.example', S],
    ['Pinecrest Supply', 'https://pinecrestsupply.example', 'E-commerce', 'Pinecrest Supply sells bulk packaging materials to independent coffee roasters.', 'Austin', 'TX', 'United States', 20, 'Seed', 'Rachel', 'Moreno', 'Head of Marketing', '', S],
    ['Nimbus Kitchen', 'https://nimbuskitchen.example', 'Consumer', 'Nimbus Kitchen was acquired by a larger food group and now operates as a subsidiary brand.', 'New York', 'NY', 'United States', 40, 'Series A', 'Theo', 'Grant', 'CEO', 'theo@nimbuskitchen.example', S],
    ['Northbeam Payments', 'https://northbeam.example', 'Fintech', '', 'New York', 'NY', 'United States', 48, 'Series A', 'Daniel', 'Okafor', 'CEO', 'daniel@northbeam.example', S],
  ];
}

/** Two prospects from an earlier (synthetic) campaign, to demonstrate "previously processed". */
function demoExistingPipeline_(now) {
  const daysAgo = function (n) { return Util.addDays(now, -n); };
  return demoEarlierCampaignRows_(now, daysAgo).map(function (r) {
    r.approvalFingerprint = Approval.fingerprint(r); // these rows were approved in the earlier campaign
    return r;
  });
}

function demoEarlierCampaignRows_(now, daysAgo) {
  return [
    {
      prospectId: 'P-0001', status: STATUS.SENT, companyName: 'Lumen Ledger', ruleScore: 100,
      qualificationNotes: 'Score 100/100 | Matched: location, size, industry, funding, title', suggestedService: 'Web Development',
      contactName: 'Priya Natarajan', contactTitle: 'CEO', contactEmail: 'priya@lumenledger.example', dataIssues: '',
      website: 'https://lumenledger.example', industry: 'Fintech', description: 'Lumen Ledger provides cash-flow forecasting for restaurant groups.',
      location: 'New York, NY, United States', employeeCount: 30, fundingStage: 'Seed', source: 'Earlier campaign (synthetic)',
      dataOrigin: DATA_ORIGIN.SYNTHETIC, dateImported: daysAgo(14), outreachMode: 'template', templateId: 'T-INITIAL',
      emailSubject: 'An idea for Lumen Ledger', emailBody: 'Hi Priya,\n\n(Earlier synthetic outreach - kept to demonstrate follow-up tracking.)',
      draftId: 'synthetic-draft-0001', draftStage: 'initial', touchCount: 1, nextFollowUpAt: daysAgo(6),
      qualifiedAt: daysAgo(14), approvedAt: daysAgo(11), draftCreatedAt: daysAgo(11), firstSentAt: daysAgo(10), lastSentAt: daysAgo(10),
      companyKey: 'd:lumenledger.example|n:lumen ledger', contactKey: 'e:priya@lumenledger.example', updatedAt: daysAgo(10),
    },
    {
      prospectId: 'P-0002', status: STATUS.CONVERTED, companyName: 'Harborview Health', ruleScore: 85,
      qualificationNotes: 'Score 85/100 | Matched: location, size, industry, title | Missed: funding (Series B)', suggestedService: 'Web Development',
      contactName: 'Nadia Volkova', contactTitle: 'COO', contactEmail: 'nadia@harborview.example', dataIssues: '',
      website: 'https://harborview.example', industry: 'Health Tech', description: 'Harborview Health builds intake forms for physiotherapy clinics.',
      location: 'Boston, MA, United States', employeeCount: 60, fundingStage: 'Series B', source: 'Earlier campaign (synthetic)',
      dataOrigin: DATA_ORIGIN.SYNTHETIC, dateImported: daysAgo(30), outreachMode: 'template', templateId: 'T-INITIAL',
      emailSubject: 'An idea for Harborview Health', emailBody: 'Hi Nadia,\n\n(Earlier synthetic outreach - kept to demonstrate conversion tracking.)',
      draftId: 'synthetic-draft-0002', draftStage: 'follow_up_1', touchCount: 2,
      qualifiedAt: daysAgo(30), approvedAt: daysAgo(28), draftCreatedAt: daysAgo(22), firstSentAt: daysAgo(27), lastSentAt: daysAgo(22),
      repliedAt: daysAgo(20), convertedAt: daysAgo(12),
      companyKey: 'd:harborview.example|n:harborview health', contactKey: 'e:nadia@harborview.example', updatedAt: daysAgo(12),
    },
  ];
}

/** Default email templates (also used by the demo). */
function defaultTemplates_() {
  return [
    {
      templateId: 'T-INITIAL', stage: 'initial', service: '', active: true,
      subject: 'An idea for {{company_name}}',
      body: 'Hi {{first_name}},\n\nI came across {{company_name}} while looking at {{industry|early-stage}} companies{{location_phrase}}. {{personalization_line}}\n\n' +
        'We\'re {{org_description}}. With teams at your stage, we usually start with {{service_lower}}: a short review of what is working today and two or three specific changes worth testing.\n\n' +
        '{{cta}}\n\n{{signature}}',
      notes: 'Default first-touch template. Works without AI.',
    },
    {
      templateId: 'T-INITIAL-CRO', stage: 'initial', service: 'Conversion Optimization', active: true,
      subject: 'Product pages at {{company_name}}',
      body: 'Hi {{first_name}},\n\nI came across {{company_name}}{{location_phrase}}. {{personalization_line}}\n\n' +
        'We\'re {{org_description}}. For online stores, we usually begin by reviewing product pages and checkout for friction, then run a few small, measurable tests.\n\n' +
        '{{cta}}\n\n{{signature}}',
      notes: 'Used when the suggested/recommended service is Conversion Optimization.',
    },
    {
      templateId: 'T-FOLLOW-1', stage: 'follow_up_1', service: '', active: true,
      subject: 'Re: {{original_subject}}',
      body: 'Hi {{first_name}},\n\nFollowing up on my note about {{service_lower}} for {{company_name}}. If it is not a priority right now, that is completely fine - just let me know and I will not keep emailing.\n\n{{cta}}\n\n{{signature}}',
      notes: 'First follow-up.',
    },
    {
      templateId: 'T-FOLLOW-2', stage: 'follow_up_2', service: '', active: true,
      subject: 'Re: {{original_subject}}',
      body: 'Hi {{first_name}},\n\nI will close the loop here so I am not cluttering your inbox. If {{service_lower}} becomes a priority for {{company_name}} later, I would be glad to help.\n\n{{signature}}',
      notes: 'Final follow-up.',
    },
  ];
}

/**
 * Sample AI responses, keyed by company name (IDs are assigned at import time).
 * Deliberately includes: a malformed score, an unsupported claim, a low-confidence result
 * and an unknown prospect ID, so validation can be demonstrated without an AI subscription.
 */
function demoAiResultsByCompany_() {
  return {
    'BrightLoop Analytics': {
      company_summary: 'BrightLoop Analytics is a 42-person, seed-stage SaaS company in New York that builds product analytics dashboards for mobile game studios.',
      qualification_score: 82,
      qualification_rationale: 'Matches target industry, size and stage, and the contact is a co-founder/CEO. Its buyers are a narrow B2B niche (game studios). Current marketing maturity is unknown.',
      potential_opportunity: 'Possibly: positioning and content aimed at game-studio product teams. This is an inference - no information about current marketing was supplied.',
      recommended_service: 'Marketing Strategy',
      outreach_angle: 'Reaching a narrow B2B audience (mobile game studios) efficiently.',
      verified_facts: ['Builds product analytics dashboards for mobile game studios', 'Seed stage', '42 employees', 'Based in New York'],
      inferred_points: ['A narrow buyer audience may make targeted content more effective than broad campaigns'],
      confidence: 'medium',
      missing_information: ['Current marketing channels', 'Target studio size'],
      email_subject: 'Reaching mobile game studios',
      email_body: 'Hi {{first_name}},\n\nBrightLoop\'s focus on analytics dashboards for mobile game studios caught my eye. When the audience is that specific, a few well-placed pieces of content often do more than broad campaigns.\n\nWe\'re {{org_description}}. With a seed-stage team, I imagine marketing time is limited, so we usually start by finding the two or three places studios actually look for tools.\n\n{{cta}}',
    },
    'Fernway Commerce': {
      company_summary: 'Fernway Commerce is an 18-person, pre-seed e-commerce company in Austin running a direct-to-consumer marketplace for refurbished outdoor gear.',
      qualification_score: 78,
      qualification_rationale: 'Early-stage e-commerce company in a target location; founder is the contact. Refurbished goods typically require buyer reassurance, which is relevant to conversion work.',
      potential_opportunity: 'Possibly: product-page clarity around item condition and returns. Inferred from the business model, not from data about their site.',
      recommended_service: 'Conversion Optimization',
      outreach_angle: 'Building buyer confidence in refurbished products.',
      verified_facts: ['Direct-to-consumer marketplace for refurbished outdoor gear', 'Pre-seed', '18 employees', 'Austin, TX'],
      inferred_points: ['Buyers of refurbished items may hesitate over condition before checkout'],
      confidence: 'medium',
      missing_information: ['Current conversion metrics', 'Traffic sources'],
      email_subject: 'Refurbished gear and first-time buyers',
      email_body: 'Hi {{first_name}},\n\nI came across Fernway Commerce and liked the idea of a marketplace for refurbished outdoor gear. With refurbished products, buyers often want extra reassurance about condition before they check out.\n\nWe\'re {{org_description}}. We often help early e-commerce teams test changes like clearer condition grading, better photos and more visible return policies.\n\n{{cta}}',
    },
    'Quillstack': {
      company_summary: 'Quillstack is a 27-person, seed-stage EdTech company in Boston offering writing-feedback software for community colleges.',
      qualification_score: 80,
      qualification_rationale: 'Target industry, size, stage and location; contact leads growth. Selling to colleges usually involves several stakeholders, where shareable content helps.',
      potential_opportunity: 'Possibly: content that faculty champions can share internally. Inferred, not verified.',
      recommended_service: 'Content Marketing',
      outreach_angle: 'Helping a faculty champion make the case internally.',
      verified_facts: ['Writing-feedback software for community colleges', 'Seed stage', '27 employees', 'Boston'],
      inferred_points: ['College purchasing likely involves multiple stakeholders'],
      confidence: 'high',
      missing_information: ['Current customer count'],
      email_subject: 'Reaching community college faculty',
      email_body: 'Hi {{first_name}},\n\nQuillstack\'s writing-feedback software for community colleges stood out to me, partly because selling into colleges usually involves several people signing off.\n\nWe\'re {{org_description}}. For education products, we tend to focus on material a faculty champion can share internally, such as short case studies and practical guides.\n\nYou may already have this covered as Head of Growth. If not, I\'d be glad to compare notes.\n\n{{cta}}',
    },
    'Parcelwise': {
      company_summary: 'Parcelwise is a 64-person, Series A SaaS company in Toronto that helps small online retailers compare shipping rates and print labels.',
      qualification_score: 76,
      qualification_rationale: 'Fits industry, size, stage and location; contact is VP of Marketing. Small online retailers are a large, price-sensitive audience.',
      potential_opportunity: 'Possibly: search-focused content for retailers researching shipping costs. Inferred.',
      recommended_service: 'Marketing Strategy',
      outreach_angle: 'Reaching small retailers at the moment they compare shipping options.',
      verified_facts: ['Helps small online retailers compare shipping rates and print labels', 'Series A', '64 employees', 'Toronto'],
      inferred_points: ['Small retailers may search for shipping comparisons when costs change'],
      confidence: 'medium',
      missing_information: ['Current acquisition channels'],
      email_subject: 'Small retailers comparing shipping rates',
      email_body: 'Hi {{first_name}},\n\nParcelwise helping small online retailers compare shipping rates is a clear, practical problem to solve. Retailers often go looking for answers exactly when their shipping costs change, which can be a useful moment to reach them.\n\nWe\'re {{org_description}}. We would look at where those retailers are searching today and what would help Parcelwise show up there.\n\n{{cta}}',
    },
    'Tandem Pantry': {
      company_summary: 'Tandem Pantry is a 12-person, seed-stage consumer company in New York selling meal-kit subscriptions built around shared cooking for couples.',
      qualification_score: 74,
      qualification_rationale: 'Target industry, size, stage and location; CEO is the contact. Its couples-focused positioning is distinctive.',
      potential_opportunity: 'Possibly: content built around the shared-cooking angle. Inferred.',
      recommended_service: 'Content Marketing',
      outreach_angle: 'Leaning into the shared-cooking positioning.',
      verified_facts: ['Meal-kit subscriptions built around shared cooking for couples', 'Seed stage', '12 employees', 'New York'],
      inferred_points: ['A clear niche angle can make content easier to differentiate'],
      confidence: 'medium',
      missing_information: ['Subscriber numbers', 'Current channels'],
      email_subject: 'Cooking together as the story',
      email_body: 'Hi {{first_name}},\n\nTandem Pantry building meal kits around couples cooking together is a nicer angle than most of the category. That kind of specific idea is usually easier to turn into content people actually share.\n\nWe\'re {{org_description}}. I would be curious whether that shared-cooking story is already front and center in your marketing, or whether there is room to do more with it.\n\n{{cta}}',
    },
    'Coralbyte Health': {
      company_summary: 'Coralbyte Health is a 35-person, seed-stage health tech company in San Francisco providing appointment reminder software for independent dental clinics.',
      qualification_score: 70,
      qualification_rationale: 'Matches all ICP criteria. Contact is the CTO, who may not own marketing decisions.',
      potential_opportunity: 'Possibly: a clinic-facing website and sign-up flow. Inferred; nothing is known about the current site.',
      recommended_service: 'Web Development',
      outreach_angle: 'Making it easy for busy clinic owners to understand and sign up.',
      verified_facts: ['Appointment reminder software for independent dental clinics', 'Seed stage', '35 employees', 'San Francisco'],
      inferred_points: ['Independent clinic owners may have little time to evaluate software'],
      confidence: 'medium',
      missing_information: ['Who owns marketing', 'Current website performance'],
      email_subject: 'Sign-up flow for dental clinics',
      email_body: 'Hi {{first_name}},\n\nCoralbyte\'s appointment reminders for independent dental clinics caught my attention. Clinic owners tend to be short on time, so the website and sign-up flow have to explain things quickly.\n\nWe\'re {{org_description}}. If the website or onboarding sits with your team, I would be happy to share a few ideas. If someone else owns it, I would appreciate a pointer.\n\n{{cta}}',
    },
    'Ledgerly': {
      company_summary: 'Ledgerly is a pre-seed fintech company automating bookkeeping categorization for freelancers.',
      qualification_score: 'very high', // MALFORMED on purpose: must be a number 0-100
      qualification_rationale: 'Strong fit.',
      potential_opportunity: 'Possibly: freelancer-focused content.',
      recommended_service: 'Content Marketing',
      outreach_angle: 'Freelancer audience.',
      verified_facts: ['Automates bookkeeping categorization for freelancers'],
      inferred_points: [],
      confidence: 'medium',
      missing_information: [],
      email_subject: 'Bookkeeping for freelancers',
      email_body: 'Hi {{first_name}},\n\nShort note about Ledgerly.\n\n{{cta}}',
    },
    'Sprout & Sill': {
      company_summary: 'Sprout & Sill is a 9-person, seed-stage e-commerce company in Brooklyn, New York, selling houseplants and planters online with care guides.',
      qualification_score: 72,
      qualification_rationale: 'Fits all ICP criteria. Its care guides suggest existing content that could support search and repeat purchases.',
      potential_opportunity: 'Possibly: extending the care guides into search-friendly content. Inferred.',
      recommended_service: 'Content Marketing',
      outreach_angle: 'Getting more value from the care guides they already publish.',
      verified_facts: ['Sells houseplants and planters online', 'Provides care guides', 'Seed stage', '9 employees'],
      inferred_points: ['Care guides could attract search traffic from new plant owners'],
      confidence: 'high',
      missing_information: ['Traffic sources'],
      email_subject: 'Your plant care guides',
      email_body: 'Hi {{first_name}},\n\nI noticed Sprout & Sill pairs its houseplants and planters with care guides. That is the kind of content new plant owners search for, and it can bring people back to buy again.\n\nWe\'re {{org_description}}. We could look at whether those guides are set up to be found and whether they lead readers back to the shop.\n\n{{cta}}',
    },
    'Gridnote': {
      company_summary: 'Gridnote is a 55-person, Series A SaaS company in Austin building a shared spreadsheet-style planner for construction project teams.',
      qualification_score: 79,
      qualification_rationale: 'Fits industry, size, stage and location; contact is the COO.',
      potential_opportunity: 'Possibly: messaging aimed at construction project managers. Inferred.',
      recommended_service: 'Marketing Strategy',
      outreach_angle: 'Positioning for construction teams who live in spreadsheets.',
      verified_facts: ['Shared spreadsheet-style planner for construction project teams', 'Series A', '55 employees'],
      inferred_points: ['Construction teams may be used to spreadsheets and wary of new tools'],
      confidence: 'high',
      missing_information: [],
      email_subject: 'Planning tools for construction teams',
      // UNSUPPORTED CLAIM on purpose: "$8M" does not appear anywhere in the supplied data.
      email_body: 'Hi {{first_name}},\n\nCongrats on Gridnote\'s recent $8M Series A. A spreadsheet-style planner for construction teams makes a lot of sense, since many of those teams already run projects in spreadsheets.\n\nWe\'re {{org_description}}. We could help sharpen how Gridnote explains the switch to project managers who are comfortable with what they have.\n\n{{cta}}',
    },
    'Northbeam Payments': {
      company_summary: 'Northbeam Payments is a 48-person, Series A fintech company in New York. No product description was supplied, so its offering is unknown.',
      qualification_score: 55,
      qualification_rationale: 'Matches size, stage, industry and location, but without a description there is no basis for a specific opportunity.',
      potential_opportunity: 'Unknown - insufficient information.',
      recommended_service: 'Marketing Strategy',
      outreach_angle: 'General introduction only; research before sending.',
      verified_facts: ['Fintech', 'Series A', '48 employees', 'New York'],
      inferred_points: [],
      confidence: 'low',
      missing_information: ['Product description', 'Target customers', 'Current marketing channels'],
      email_subject: 'Introduction from a small consulting team',
      email_body: 'Hi {{first_name}},\n\nI came across Northbeam Payments while looking at fintech teams in New York.\n\nWe\'re {{org_description}}. I do not know enough about your product yet to suggest anything specific, so I would rather ask than guess: is marketing or your website something you are focused on this year?\n\n{{cta}}',
    },
  };
}

/**
 * Builds the sample AI response JSON for the CURRENT pending batch by mapping company
 * names to the prospect IDs that were actually assigned. Adds one result for an unknown ID.
 * @param {Array} records pipeline records
 * @param {string=} batchId include batch_id when known
 */
function buildDemoAiResponse_(records, batchId) {
  const byCompany = demoAiResultsByCompany_();
  const results = [];
  records.forEach(function (r) {
    const sample = byCompany[r.companyName];
    if (!sample || r.status !== STATUS.AWAITING_AI) return;
    results.push(Object.assign({ prospect_id: r.prospectId }, sample));
  });
  results.push({
    prospect_id: 'P-0999', company_summary: 'Result for a prospect that is not in this batch.', qualification_score: 60,
    qualification_rationale: 'n/a', potential_opportunity: 'n/a', recommended_service: 'Marketing Strategy',
    outreach_angle: 'n/a', verified_facts: [], inferred_points: [], confidence: 'medium', missing_information: [],
    email_subject: 'Hello', email_body: 'Hi {{first_name}},\n\nThis result should be rejected as unmatched.\n\n{{cta}}',
  });
  const out = { results: results };
  if (batchId) out.batch_id = batchId;
  return JSON.stringify(out, null, 2);
}

/** A response that is not valid JSON (truncated mid-object), for the malformed-input demo. */
function demoMalformedAiResponse_() {
  return '```json\n{\n  "batch_id": "B-DEMO",\n  "results": [\n    {\n      "prospect_id": "P-0003",\n      "company_summary": "BrightLoop Analytics is a seed-stage SaaS company",\n      "qualification_score": 82,\n      "confidence": "medium"\n';
}

/** Writes the synthetic dataset into an initialized workspace. Refuses to mix with real data. */
function loadDemoData_(ss) {
  return withDocumentLock_(function () {
    const run = Runs.start('load-demo');
    const pipeline = Table.open(ss.getSheetByName(SHEETS.PIPELINE), PIPELINE_SCHEMA);
    const real = pipeline.records().filter(function (r) { return r.prospectId && r.dataOrigin !== DATA_ORIGIN.SYNTHETIC; });
    if (real.length) {
      throw new UserError('The Pipeline contains ' + real.length + ' non-synthetic prospect(s). Demo data is only loaded into a workspace without real data. Use a copy of the spreadsheet for demos.');
    }
    const rawSheet = ss.getSheetByName(SHEETS.RAW);
    if (rawSheet.getLastRow() > 1 || pipeline.records().length) {
      throw new UserError('Demo data is already loaded (or the workspace has data). Use Setup > Reset Demo Data first.');
    }
    const now = Clock.now();
    // Raw Imports: header row + data rows, starting at column E (system columns A-D stay blank).
    const rows = [DEMO_RAW_HEADERS.slice()].concat(demoRawRows_().map(function (r) { return r.slice(); }));
    ensureSheetSize_(rawSheet, rows.length, RAW_DATA_START_COL + DEMO_RAW_HEADERS.length - 1);
    rawSheet.getRange(1, RAW_DATA_START_COL, rows.length, DEMO_RAW_HEADERS.length).setValues(rows);

    pipeline.append(demoExistingPipeline_(now));
    pipeline.commit();

    ConfigService.setValue(ss, 'DRY_RUN', 'TRUE');
    run.count('succeeded', demoRawRows_().length + 2);
    run.info('Demo', 'Loaded ' + demoRawRows_().length + ' synthetic raw rows and 2 earlier-campaign prospects. DRY_RUN set to TRUE.');
    return run.finish(ss, 'Success', 'Synthetic demo data loaded.');
  });
}

/** Removes synthetic rows only. Real rows are never touched. */
function resetDemoData_(ss) {
  return withDocumentLock_(function () {
    const run = Runs.start('reset-demo');
    let removed = 0;
    const pipeSheet = ss.getSheetByName(SHEETS.PIPELINE);
    const pipeline = Table.open(pipeSheet, PIPELINE_SCHEMA);
    const synthRows = pipeline.records().filter(function (r) { return Util.normalizeOrigin(r.dataOrigin) === DATA_ORIGIN.SYNTHETIC; })
      .map(function (r) { return r._row; }).sort(function (a, b) { return b - a; });
    synthRows.forEach(function (row) { pipeSheet.deleteRows(row, 1); removed++; });

    const rawSheet = ss.getSheetByName(SHEETS.RAW);
    const raw = Table.open(rawSheet, RAW_SYSTEM_SCHEMA);
    const originHeaderIdx = raw.headers.indexOf('Data Origin');
    const rawRows = raw.records().filter(function (r) {
      const v = originHeaderIdx === -1 ? '' : Util.str(r._values[originHeaderIdx]);
      return v === DATA_ORIGIN.SYNTHETIC || v === 'Data Origin';
    }).map(function (r) { return r._row; }).sort(function (a, b) { return b - a; });
    rawRows.forEach(function (row) { rawSheet.deleteRows(row, 1); removed++; });
    // If only the demo header row remains, clear it so a real export can be pasted at E1.
    if (rawSheet.getLastRow() <= 1 && originHeaderIdx !== -1) {
      rawSheet.getRange(1, RAW_DATA_START_COL, 1, Math.max(1, rawSheet.getLastColumn() - RAW_DATA_START_COL + 1)).clearContent();
    }
    // AI batch history is only cleared when no real prospects remain (it may reference them).
    const remaining = Table.open(pipeSheet, PIPELINE_SCHEMA).records().filter(function (r) { return r.prospectId; });
    if (!remaining.length) {
      const aiSheet = ss.getSheetByName(SHEETS.AI);
      const batches = Table.open(aiSheet, AI_BATCH_SCHEMA);
      batches.records().map(function (r) { return r._row; }).sort(function (a, b) { return b - a; })
        .forEach(function (row) { aiSheet.deleteRows(row, 1); });
    }
    run.count('succeeded', removed);
    run.info('Demo', 'Removed ' + removed + ' synthetic rows' + (remaining.length ? '.' : ' and cleared AI batch history.'));
    return run.finish(ss, 'Success', 'Removed ' + removed + ' synthetic rows.');
  });
}

/**
 * Runs the complete workflow on synthetic data in DRY RUN mode and returns a report.
 * Every step goes through the same orchestrators a user triggers from the menu.
 */
function runFullDemo_(ss) {
  const steps = [];
  const step = function (name, fn, describe) {
    const t0 = new Date().getTime();
    const res = fn();
    steps.push([name, new Date().getTime() - t0, describe ? describe(res) : (res && res.summary) || '']);
    return res;
  };
  const needsInit = sheetOrder_().some(function (n) { return !ss.getSheetByName(n); });
  if (needsInit) step('Initialize workspace', function () { return initializeWorkspace_(ss); });
  const pipe = Table.open(ss.getSheetByName(SHEETS.PIPELINE), PIPELINE_SCHEMA).records();
  if (pipe.some(function (r) { return r.prospectId && r.dataOrigin !== DATA_ORIGIN.SYNTHETIC; })) {
    throw new UserError('This spreadsheet contains real prospects. Run the demo in a separate copy (File > Make a copy) so demo and real data never mix.');
  }
  const rawSheet = ss.getSheetByName(SHEETS.RAW);
  if (pipe.length || rawSheet.getLastRow() > 1) step('Reset previous demo data', function () { return resetDemoData_(ss); });
  step('Load synthetic data', function () { return loadDemoData_(ss); });
  step('1. Import & validate', function () { return importProspects_(ss); });
  step('2. Rule-based qualification', function () { return qualifyProspects_(ss); });
  const batch = step('3. Generate AI batch prompt', function () { return generateAiBatch_(ss); },
    function (r) { return r.count + ' prospects in ' + r.batchId + ' (prompt ' + r.prompt.length + ' chars; contact fields excluded, ' + r.redactions + ' free-text redaction(s))'; });
  const records = Table.open(ss.getSheetByName(SHEETS.PIPELINE), PIPELINE_SCHEMA).records();
  const sample = buildDemoAiResponse_(records, batch.batchId);
  step('4a. Import malformed AI response', function () { return importAiResults_(ss, demoMalformedAiResponse_()); },
    function (r) { return 'Rejected as expected: ' + r.error; });
  const imp = step('4b. Import sample AI response', function () { return importAiResults_(ss, sample); },
    function (r) { return r.summary.summary; });
  step('4c. Re-import same response (idempotency)', function () { return importAiResults_(ss, sample); },
    function (r) { return r.accepted + ' accepted, ' + r.skipped + ' skipped as already imported, ' + r.rejected + ' rejected.'; });
  step('5. Generate outreach', function () { return generateOutreach_(ss); });
  step('6. Simulated reviewer approval', function () {
    const all = Table.open(ss.getSheetByName(SHEETS.PIPELINE), PIPELINE_SCHEMA).records();
    const rows = all.filter(function (r) {
      return (r.status === STATUS.QUALIFIED || r.status === STATUS.ENRICHED) && !Util.isBlank(r.emailBody) &&
        !Issues.hasAny(r.outreachIssues, BLOCKING_OUTREACH_ISSUES);
    }).map(function (r) { return r._row; });
    return transitionRows_(ss, rows, STATUS.APPROVED, 'manual').summary;
  });
  step('7. Refresh follow-ups', function () { return refreshFollowUps_(ss); });
  const drafts = step('8. Gmail drafts (DRY RUN)', function () { return createDrafts_(ss, { live: false }); },
    function (r) { return r.summary.summary; });
  step('Refresh dashboard', function () { return refreshDashboard_(ss); },
    function (m) { return m.total + ' prospects, ' + m.qualified + ' qualified, ' + m.enriched + ' AI-enriched'; });

  const totalMs = steps.reduce(function (a, s) { return a + s[1]; }, 0);
  const rejected = imp.outcomes.filter(function (o) { return o.action === 'reject'; })
    .map(function (o) { return [o.prospectId || '(none)', 'Rejected', o.reasons.join('; ')]; });
  const flagged = imp.outcomes.filter(function (o) { return o.action === 'accept' && o.reasons.length; })
    .map(function (o) { return [o.prospectId, 'Enriched, flagged', o.reasons.join('; ')]; });
  const report = draftReport_(drafts);
  report.intro = 'Full workflow completed on synthetic data in ' + (totalMs < 1000 ? totalMs + ' ms' : (totalMs / 1000).toFixed(1) + ' s') +
    ' of measured processing time. ' + drafts.summary.summary;
  report.notice = 'SYNTHETIC DEMO - every company and person is fictional, all addresses use the reserved .example domain, and no Gmail drafts were created.';
  report.sections.unshift(
    { heading: 'Steps (measured)', columns: ['Step', 'ms', 'Result'], rows: steps },
    { heading: 'AI response validation', columns: ['Prospect', 'Outcome', 'Details'], rows: rejected.concat(flagged) }
  );
  return report;
}
