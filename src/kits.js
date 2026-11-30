'use strict';
// The template pack: ten finished business kits, for paying customers.
//
// Each kit is a whole business set up and written: a website, a page flow that brings in leads or
// sales (with its follow-up emails), products with prices, booking hours, what the AI assistant
// should know, and a handful of example people so every screen has something in it. All the words
// are finished, not [placeholders], so a kit is ready to publish once the owner changes the details
// that are theirs (name, town, prices). Example people are tagged "example" and removed in one go.
//
// A kit is built from the regular site and page templates; `fill` replaces their sample words.
// A fill value that's a list is used in order, one per place the sample word appears.

const nextWeekday = (wd, hour, tz = 'America/New_York') => {
  // The next given weekday (0 = Sunday) at least four days away, as the editor's date-and-time text.
  const d = new Date(Date.now() + 4 * 864e5);
  while (d.getUTCDay() !== wd) d.setUTCDate(d.getUTCDate() + 1);
  return `${d.toISOString().slice(0, 10)}T${String(hour).padStart(2, '0')}:00`;
};

const KITS = [
  {
    key: 'coach', label: 'Life & business coach', business_type: 'coach', color: '#9a4a2e',
    blurb: 'A coaching website, a free discovery-call page with follow-ups, three coaching packages and weekday call hours.',
    about: 'I spent ten years leading teams before I trained as a coach. Now I help founders and people changing careers get clear, decide, and follow through, one honest conversation at a time.',
    site: { template: 'coach', name: 'Maya Brooks Coaching', fill: { '[your name]': 'Maya Brooks', '[Price]': ['$450', '$1,200', '$295'], '[date]': 'March 3' } },
    funnels: [{ template: 'consult', name: 'Free discovery call', copy: { headline: 'Know your *next move* in 30 minutes', subheadline: 'A free, no-pressure call to get clear on what you want and the first step to get there.', button: 'Book my free call', thank_you: 'Your call is booked' } }],
    products: [
      { name: 'Strategy day', price: 1200, description: 'A full day together. You leave with a written 90-day plan.' },
      { name: 'Group program', price: 295, description: 'Six weekly group calls with people working on the same thing.' },
      { name: '1:1 coaching (monthly)', price: 450, billing: 'monthly', description: 'Weekly calls and messages between sessions.' },
    ],
    booking: { title: 'Free discovery call', length: 30, days: [1, 2, 3, 4], start: '10:00', end: '16:00', location: 'Video call. The link comes with your confirmation.' },
    ai: { goal: 'book', notes: '1:1 coaching is $450 a month (weekly calls). Strategy days are $1,200. The group program is $295 for six weeks. I work with founders and people changing careers. First calls are free and 30 minutes.' },
    people: [['Jordan', 'Lee', 'Booked a discovery call'], ['Priya', 'Shah', 'Signed up from the website'], ['Sam', 'Ortiz', 'Bought the group program']],
  },
  {
    key: 'trades', label: 'Plumber & home services', business_type: 'services', color: '#1f5f4a',
    blurb: 'A trades website with services and emergency line, a free-quote page with follow-ups, and weekday quote visits.',
    about: 'Clearwater is a family business: two vans, four licensed plumbers and one rule. We tell you the price before we start, and we leave your home cleaner than we found it.',
    site: { template: 'services', name: 'Clearwater Plumbing', fill: { 'What’s included, how long it takes, and starting prices.': 'Fixed prices before we start, and most jobs done in one visit.', '[year]': '2009', '[service]': 'plumbing', '[your town]': 'Durham', '[Service one]': ['Repairs', 'Leaks and repairs'], '[Service two]': ['Installations', 'Water heaters'], '[Service three]': ['Drains', 'Bathroom refits'], '[phone]': '(919) 555-0142', '[days]': 'two days', '[business name]': 'Clearwater Plumbing', '[town]': 'Durham',
      'Short description of what you do.': ['Leaks, drips, running toilets and burst pipes, fixed properly the first time.', 'New fixtures, water heaters and dishwashers, fitted and tested.', 'Slow and blocked drains cleared, with a camera check if needed.'],
      'What’s included, typical timeline, starting price.': ['Most leaks fixed in one visit. From $95.', 'Tank and tankless, removed and fitted in a day. From $1,150.', 'Full bathroom plumbing in 3–5 days. Free quote.'] } },
    funnels: [{ template: 'consult', name: 'Free quote', copy: { headline: 'A clear, *fixed price* before we start', subheadline: 'Tell us what’s going on. We’ll reply today with a price or a time to take a look.', button: 'Get my free quote', thank_you: 'We’ve got your request' } }],
    products: [
      { name: 'Call-out and first hour', price: 95, description: 'A licensed plumber at your door, first hour of work included.' },
      { name: 'Water heater install', price: 1150, description: 'A new 50-gallon heater, fitted, tested and the old one taken away.' },
    ],
    booking: { title: 'Quote visit', length: 30, days: [1, 2, 3, 4, 5], start: '08:00', end: '17:00', location: 'At your home. We’ll text when we’re on the way.' },
    ai: { goal: 'book', notes: 'Call-outs are $95 including the first hour. Water heaters from $1,150 fitted. We cover Durham, Chapel Hill and Raleigh. Emergencies: call (919) 555-0142. Licensed and insured. We don’t do gas lines.' },
    people: [['Dana', 'Whitfield', 'Asked for a quote: leaking kitchen tap'], ['Marcus', 'Bell', 'Booked a quote visit'], ['Elena', 'Ruiz', 'Paid for a call-out']],
  },
  {
    key: 'salon', label: 'Hair salon & spa', business_type: 'local', color: '#8a3b5c',
    blurb: 'A salon website with services and prices, an online booking page with reminders, gift cards and opening hours.',
    about: 'We opened in 2016 with two chairs and a coffee machine. We still take our time with every client and never rush a consultation.',
    site: { template: 'wellness', name: 'Franklin Street Salon', fill: { '· what’s included': ['· consultation, wash and style', '· consultation, colour and gloss', '· wash and blow-dry'], 'Specialty and a line about them.': ['Cuts and curly hair. 12 years behind the chair.', 'Colour specialist who loves a big change.'], '[town]': 'Chapel Hill', '[Massage / hair / yoga]': 'Cut, colour or a blow-dry', '[Service]': ['Cut and finish', 'Colour', 'Blow-dry', 'Cut and finish', 'Full colour', 'Blow-dry'], '[price]': ['55', '95', '40', '55', '95', '40'], '[length]': ['60', '120', '45', '60', '120', '45'],
      '[What happens first]': 'A proper chat about what you want before anything is cut', '[What makes your space special]': 'Big windows, good coffee and no rush', '[How they’ll feel after]': 'Like yourself, only better', '[24 hours]': '24 hours', '[Name]': ['Alex', 'Jo'], '[Street]': '142 Franklin St', '[Town]': 'Chapel Hill' } },
    funnels: [{ template: 'booking', name: 'Book an appointment', copy: { headline: 'Book your *next appointment*', subheadline: 'Pick a time that suits you. We’ll send a reminder the day before.', button: 'Book my time', thank_you: 'You’re booked in' } }],
    products: [{ name: 'Gift card', price: 50, description: 'Good for any service, and it never expires.' }],
    booking: { title: 'Cut and finish', length: 60, days: [2, 3, 4, 5, 6], start: '09:00', end: '18:00', location: '142 Franklin St, Chapel Hill' },
    ai: { goal: 'book', notes: 'Cut and finish $55 (60 min). Colour from $95 (2 hours). Blow-dry $40. Open Tuesday to Saturday, 9 to 6. Free parking behind the building. Cancel with 24 hours’ notice. Gift cards any amount.' },
    people: [['Hannah', 'Price', 'Booked a cut and finish'], ['Leo', 'Martin', 'Bought a gift card'], ['Grace', 'Kim', 'Regular: colour every 8 weeks']],
  },
  {
    key: 'cafe', label: 'Café & restaurant', business_type: 'local', color: '#7a4e24',
    blurb: 'A café website with menu, story and hours, a newsletter page with a welcome treat, and a catering inquiry form.',
    about: 'We started baking bread in a home oven in 2015. Now we bake every morning at 5 for the neighbours who keep coming back.',
    site: { template: 'restaurant', name: 'Hearth & Crumb', fill: { '[Restaurant name]': 'Hearth & Crumb', '[Street]': ['88 Main St', '88 Main St'], '[Town]': ['Carrboro', 'Carrboro'], '[A dish people come back for]': 'Sourdough baked here every morning', '[Where your ingredients come from]': 'Eggs, milk and greens from farms within 30 miles', '[Something that makes you special]': 'A big table for everyone and no laptops at lunch',
      '[Dish]': ['Sourdough toast', 'Breakfast plate', 'Shakshuka', 'Grain bowl', 'Grilled cheese', 'Cardamom bun'], '[price]': ['6', '14', '13', '12', '10', '4'],
      'Short description.': ['House sourdough, salted butter and jam.', 'Eggs your way, bacon or mushrooms, toast and greens.', 'Baked eggs in spiced tomatoes with yoghurt and bread.', 'Farro, roast squash, herbs, feta and tahini.', 'Three cheeses on sourdough, with pickles.', 'Our most-asked-for pastry. Usually gone by 11.'] } },
    funnels: [{ template: 'newsletter', name: 'Newsletter', copy: { headline: 'A free *cardamom bun* on us', subheadline: 'Join our weekly email for the specials, and your first bun is free.', button: 'Send my bun', thank_you: 'See you soon!' } }],
    products: [{ name: 'Catering for 10', price: 180, description: 'Sandwiches, salads and pastries for ten, ready to collect.' }],
    booking: { title: 'Catering chat', length: 20, days: [1, 2, 3, 4, 5], start: '14:00', end: '16:00', location: 'Phone call.' },
    ai: { goal: 'answer', notes: 'Open every day 7am to 3pm at 88 Main St, Carrboro. No reservations, walk in. Catering for 10 is $180, order 48 hours ahead. Vegan and gluten-free options every day. Dogs welcome on the patio.' },
    people: [['Olivia', 'Grant', 'Joined the newsletter'], ['Ben', 'Foster', 'Asked about catering for 20'], ['Mia', 'Chen', 'Joined the newsletter']],
  },
  {
    key: 'course', label: 'Online course creator', business_type: 'coach', color: '#4338ca',
    blurb: 'A creator website, a webinar with sign-ups, reminders, watch room and replay, a course to sell and a members area.',
    about: 'I learned to draw at 35 after years of saying I couldn’t. Since then I’ve taught more than 9,000 beginners the same simple steps that worked for me.',
    site: { template: 'personal', name: 'Theo Grant Drawing', fill: { '[Your name]': 'Theo Grant', '[your name]': 'Theo', '[What you’re known for, in one sentence: who you help and the result they get.]': 'I help beginners learn to draw with confidence in 30 days, ten minutes a day.', '[the change you help with]': 'drawing every day', '[Program one]': 'Drawing in 30 days', '[Program two]': 'Sketchbook club', '[Program three]': 'Private feedback',
      '[Town, State]': ['Asheville, NC', 'Asheville, NC'], '[Your next event]': 'Sketch walk', '[A live workshop]': 'Live: drawing hands', '[Your flagship event]': 'Weekend drawing retreat', '[coach]': 'teacher', '[Years]': ['12', '12'], '[Number]': ['9,000', '40', '9,000', '2'] } },
    funnels: [{ template: 'webinar', name: 'Free drawing class', webinar: { title: 'Draw anything in 3 steps', minutes: 60, replayHours: 48 }, fill: { '[get the result]': 'draw anything you can see', '[time]': '30 days', '[their worry]': 'you “can’t draw a straight line”', '[Lesson one]': 'Seeing shapes', '[Lesson two]': 'Light and shadow', '[Lesson three]': 'A daily habit that sticks', '[the title]': 'Draw anything in 3 steps', '[the offer]': 'Drawing in 30 days', '[What they get]': '30 short video lessons' } }],
    products: [{ name: 'Drawing in 30 days', price: 149, description: '30 short lessons, worksheets and lifetime access.', sell: true }],
    booking: { title: 'Course questions', length: 15, days: [2, 4], start: '12:00', end: '14:00', location: 'Video call.' },
    ai: { goal: 'buy', notes: 'Drawing in 30 days is $149: 30 video lessons of about 10 minutes, worksheets, lifetime access and a 30-day refund. Total beginners welcome. A pencil and paper is all you need. The free class runs most weeks.' },
    people: [['Ava', 'Morris', 'Signed up for the free class'], ['Noah', 'Patel', 'Watched the class replay'], ['Ella', 'Young', 'Bought Drawing in 30 days']],
  },
  {
    key: 'author', label: 'Author selling books & PDFs', business_type: 'coach', color: '#a9402c',
    blurb: 'An author website, a book sales page with checkout and a free sample chapter page. Attach your PDF and it’s delivered on payment.',
    about: 'I found my first typewriter at a yard sale in 2004 and spent a year bringing it back to life. I’ve restored hundreds since, and wrote down everything I wish I’d known.',
    site: { template: 'personal', name: 'Ruth Calloway', fill: { '[Your name]': 'Ruth Calloway', '[your name]': 'Ruth', '[What you’re known for, in one sentence: who you help and the result they get.]': 'I write practical, warm books about restoring old typewriters and the people who love them.', '[the change you help with]': 'bringing an old machine back to life', '[Program one]': 'The Typewriter Handbook', '[Program two]': 'Restoration workshop', '[Program three]': 'Signed copies',
      '[Town, State]': ['Portland, ME', 'Portland, ME'], '[Your next event]': 'Book signing', '[A live workshop]': 'Live: cleaning and oiling', '[Your flagship event]': 'Restoration weekend', '[coach]': 'restorer', '[Years]': ['20', '20'], '[Number]': ['3,000', '25', '3,000', '3'] } },
    funnels: [
      { template: 'book_offer', name: 'The Typewriter Handbook', fill: { '[Your book title]': 'The Typewriter Handbook', '[your book title]': 'The Typewriter Handbook', '[Promise one]': 'Clean, oil and adjust any manual machine', '[promise two]': 'find parts that still exist', '[promise three]': 'type on it for another fifty years', '[Ships season and year]': 'Available now as a PDF', '[A bonus, if you include one]': 'Bonus: a printable parts checklist',
        '[life or craft]': 'restoration', '[the new way]': 'patient, careful restoration', '[reader]': 'collector', '[maker]': 'restorer', '[Your honest reason]': 'I wanted the book I couldn’t find when I started', '[What happens after they read it]': 'Your first machine, working, by the weekend', '[What it isn’t]': 'It isn’t a price guide', '[Your name]': 'Ruth Calloway', '[What you do]': 'Restorer and writer' } },
      { template: 'optin', name: 'Free sample chapter', copy: { headline: 'Read *chapter one* free', subheadline: 'The first chapter of The Typewriter Handbook, as a PDF, straight to your inbox.', button: 'Send me chapter one', thank_you: 'Chapter one is on its way' } },
    ],
    products: [{ name: 'The Typewriter Handbook (PDF)', price: 19, description: '212 pages, with photos and a printable parts checklist. Instant download.', sell: true }],
    ai: { goal: 'buy', notes: 'The Typewriter Handbook is a $19 PDF, 212 pages, instant download. Covers manual machines from 1920 to 1980. Not a price guide. Sample chapter free. Refunds within 30 days, no questions.' },
    people: [['Walter', 'Hayes', 'Downloaded the sample chapter'], ['Ines', 'Moreau', 'Bought the PDF'], ['Pete', 'Okafor', 'Downloaded the sample chapter']],
  },
  {
    key: 'maker', label: 'Maker & online shop', business_type: 'shop', color: '#7a4e24',
    blurb: 'A shop website with collections, a product page that ships with an address at checkout, and a welcome-discount sign-up.',
    about: 'I’m June. I make every piece in my Asheville studio from local clay, in small batches, by hand. Nothing leaves the studio unless I’d use it at my own table.',
    site: { template: 'shop', name: 'June Alder Ceramics', fill: { ': one line on why people love it.': [': the one people buy twice.', ': for slow pour-over mornings.', ': deep enough for ramen, pretty enough for the table.'], '[things]': 'ceramics', '[town]': 'Asheville', '[Product]': ['Everyday mug', 'Pour-over set', 'Serving bowl'], '[price]': ['38', '96', '72'], '[Your materials]': 'Local stoneware clay and lead-free glazes', '[How it’s made]': 'Thrown, trimmed and glazed by hand, one at a time', '[How long it lasts]': 'Dishwasher safe and made to be used every day for years',
      '[Collection]': ['Mugs', 'Bowls', 'Gifts'], 'Short description.': ['Six glazes, two sizes.', 'For soup, salad and sharing.', 'Ready to give, wrapped by hand.'] } },
    funnels: [
      { template: 'product_page', name: 'Everyday mug', fill: { '[Product name]': 'Everyday mug', '[product name]': 'everyday mug', '[One line on what it is and who it’s for.]': 'A hand-thrown 12 oz mug for the first coffee of the day.', '[Ships in … / Instant access]': 'Ships in 3–5 days', '[What’s included]': 'One hand-thrown 12 oz mug', '[A bonus, if there is one]': 'Wrapped by hand, ready to give',
        '[first change]': 'Coffee that stays warm longer', '[second change]': 'A handle that fits every hand', '[third change]': 'A mug that’s only yours', '[day / project]': 'morning', '[who they become]': 'someone with a favourite mug', '[Your name]': 'June Alder', '[Your town]': 'Asheville', '[Day]': 'Friday', '[time]': 'noon', '[One honest line on why now is a good time.]': 'This batch is the last in the winter glazes.', 'Say how it’s delivered and how long it takes, honestly.': 'Mugs ship in 3–5 days, wrapped in paper and packed to survive the trip.' } },
      { template: 'optin', name: 'Welcome discount', copy: { headline: '*10% off* your first order', subheadline: 'Join the studio letter for new batches before anyone else, and 10% off now.', button: 'Send my code', thank_you: 'Your code is in your inbox' } },
    ],
    products: [{ name: 'Everyday mug', price: 38, description: 'Hand-thrown 12 oz stoneware mug.', ships: true, shipping: 8, sell: true }],
    ai: { goal: 'buy', notes: 'Everyday mugs are $38, 12 oz, dishwasher safe. Shipping is $8 in the US, 3–5 days. Every piece is made by hand so glazes vary a little. Returns within 30 days if it arrives damaged.' },
    people: [['Clara', 'Nguyen', 'Bought an everyday mug'], ['Isaac', 'Ward', 'Joined for the welcome discount'], ['Lucy', 'Bishop', 'Asked about wholesale']],
  },
  {
    key: 'fitness', label: 'Personal trainer & studio', business_type: 'local', color: '#0f766e',
    blurb: 'A fitness studio website, a free starter-plan sign-up with follow-ups, monthly memberships and session bookings.',
    about: 'I’m Chris. I opened the studio for people who feel out of place in big gyms. Small classes, coaches who know your name, and progress you can feel.',
    site: { template: 'wellness', name: 'Glenwood Strength', fill: { '· what’s included': ['· a personal plan and monthly check-ins', '· six people at most', '· goals, a movement check and a plan'], 'Specialty and a line about them.': ['Strength and mobility. Former college rower.', 'Beginners and comebacks. Pre- and post-natal certified.'], '[town]': 'Raleigh', '[Massage / hair / yoga]': 'Strength training', '[Service]': ['Personal training', 'Small group', 'Intro session', 'Personal training', 'Small group', 'Intro session'], '[price]': ['70', '25', '0', '70', '25', '0'], '[length]': ['60', '45', '30', '60', '45', '30'],
      '[What happens first]': 'A free intro session to see where you are', '[What makes your space special]': 'A small, friendly gym with no mirrors-and-ego', '[How they’ll feel after]': 'Stronger, and proud you showed up', '[24 hours]': '12 hours', '[Name]': ['Chris', 'Nadia'], '[Street]': '410 Glenwood Ave', '[Town]': 'Raleigh' } },
    funnels: [{ template: 'optin', name: 'Free 4-week plan', copy: { headline: 'Get stronger in *4 weeks*', subheadline: 'A free, printable plan: three 30-minute workouts a week, no equipment needed.', button: 'Send my plan', thank_you: 'Your plan is on its way' } }],
    products: [{ name: 'Membership (monthly)', price: 120, billing: 'monthly', description: 'Unlimited small-group classes.' }, { name: '10 personal sessions', price: 650, description: 'Ten 1:1 sessions, use them within 6 months.' }],
    booking: { title: 'Free intro session', length: 30, days: [1, 2, 3, 4, 5, 6], start: '07:00', end: '19:00', location: '410 Glenwood Ave, Raleigh' },
    ai: { goal: 'book', notes: 'Intro sessions are free (30 min). Personal training $70 an hour, or 10 sessions for $650. Membership $120 a month for unlimited group classes. Open 6am to 8pm weekdays, 8 to 2 Saturdays. All levels welcome.' },
    people: [['Ryan', 'Cole', 'Downloaded the 4-week plan'], ['Sofia', 'Diaz', 'Booked an intro session'], ['Tom', 'Reed', 'Member since March']],
  },
  {
    key: 'realestate', label: 'Real estate agent', business_type: 'services', color: '#1b4f72',
    blurb: 'An agent website, a free home-value guide page with follow-ups for sellers, and valuation call bookings.',
    about: 'I’ve sold homes in Cary for 14 years. I give straight answers, I never push, and I’ll tell you if now isn’t the right time to sell.',
    site: { template: 'modern', name: 'Cary Home Team', fill: { '[Your town]': 'Cary', '[What you do]': 'Homes bought and sold', '[Your strongest promise]': 'Straight answers, never pressure', '[Why people pick you]': '14 years selling homes in Cary and Apex', '[A fact that builds trust]': '9 in 10 homes sold at or above asking last year',
      '[Service one]': ['Selling your home', 'Selling your home'], '[Service two]': ['Buying a home', 'Buying a home'], '[Service three]': ['Home valuation', 'Home valuation'], '[Service four]': 'Relocation help',
      'What’s included and who it’s for.': ['Pricing, photos, viewings and every step to closing.', 'Finding the right home, and getting it at the right price.', 'What your home would sell for today, free and without obligation.'],
      'From $[price]. What’s included.': ['Commission agreed up front, paid only when you sell.', 'Usually paid by the seller, so free to you.', 'Free. A written valuation within two days.', 'Free. Schools, areas and a tour of both before you move.'] } },
    funnels: [{ template: 'optin', name: 'Home value guide', copy: { headline: 'What’s your home *really* worth?', subheadline: 'A free guide to pricing your home in Cary this year, with recent sales on your street.', button: 'Send my guide', thank_you: 'Your guide is on its way' } }],
    products: [],
    booking: { title: 'Home valuation call', length: 30, days: [1, 2, 3, 4, 5, 6], start: '09:00', end: '18:00', location: 'Phone, or at your home if you prefer.' },
    ai: { goal: 'book', notes: 'I sell homes in Cary, Apex and Morrisville. Valuations are free and take 30 minutes. Commission is discussed on the call, never in writing first. I don’t do rentals or commercial property.' },
    people: [['Linda', 'Park', 'Downloaded the home value guide'], ['George', 'Adams', 'Booked a valuation call'], ['Rosa', 'Lopez', 'Buying: 3 beds near schools']],
  },
  {
    key: 'nonprofit', label: 'Nonprofit & community group', business_type: 'nonprofit', color: '#5b3f8c',
    blurb: 'A nonprofit website, a monthly donation, a newsletter sign-up with a welcome series and volunteer call bookings.',
    about: 'Durham Food Share started in 2014 with one folding table. Today more than 200 volunteers share fresh food with anyone who needs it, every Saturday.',
    site: { template: 'studio', name: 'Durham Food Share', fill: { '[Your town]': 'Durham', '[year]': '2014', '[Your business]': 'Durham Food Share', '[Offering one]': 'Weekly food share', '[Offering two]': 'Community kitchen', '[Offering three]': 'School holiday meals',
      '[What makes you different]': 'Run by neighbours, for neighbours', '[A promise you keep]': 'No forms, no questions, no shame', '[Something people always mention]': 'The Saturday soup', '[business]': 'Durham Food Share', '[Project]': ['Winter coat drive', 'Garden beds at Lakewood', 'Summer lunch club', 'Cooking classes'], '[Street]': '12 Pettigrew St', '[Town]': 'Durham',
      'A sentence on what it is and why people love it.': ['Fresh food every Saturday morning for anyone who needs it.', 'Volunteers cook together and share a hot meal on Wednesdays.', 'Lunches for kids when school is out, all summer.'], 'What it was and the result.': ['300 warm coats to families before December.', 'Six raised beds now growing food for the share.', '4,000 lunches served in eight weeks.', 'Twelve classes, forty new cooks.'] } },
    funnels: [{ template: 'newsletter', name: 'Monthly newsletter', copy: { headline: 'See where your *help* goes', subheadline: 'One email a month: what we shared, who helped, and what we need next.', button: 'Keep me posted', thank_you: 'Thank you for joining' } }],
    products: [{ name: 'Monthly gift', price: 15, billing: 'monthly', description: 'Feeds a family for a week, every month.' }, { name: 'One-time gift', price: 50, description: 'Stocks the Saturday share for one family for a month.' }],
    booking: { title: 'Volunteer chat', length: 15, days: [1, 3, 5], start: '10:00', end: '15:00', location: 'Phone call.' },
    ai: { goal: 'answer', notes: 'The food share is every Saturday 9 to noon at 12 Pettigrew St. Anyone can come, no forms. Volunteers: Saturdays and Wednesdays, sign up for a 15-minute chat. Monthly gifts from $15. We are a 501(c)(3).' },
    people: [['Karen', 'Holt', 'Monthly donor'], ['Jamal', 'Brooks', 'Volunteers on Saturdays'], ['Amy', 'Fischer', 'Joined the newsletter']],
  },
];

// The owner's story, wherever a template asks for it (about sections, bios).
const story = (text) => Object.fromEntries([
  'Tell your story in a few lines: who you help, why you do this work, and what makes your approach different.',
  'Tell your story: who you help, why you do this work, and what makes your approach different.',
  'Tell your story in a few lines: where you started, what you learned, and who you help now.',
  'Tell your story: the turning point, what you believe, and who you help.',
  'A few warm sentences about who you are, why you do this and who you help. People buy from people.',
  'A few warm sentences about who you are, why you do this and who you help.',
  'Your story, your process and your materials.',
].map((k) => [k, text]));

// Replace sample words in every string of a value. Lists are used in order, one per place.
function fillAll(value, fill) {
  const used = {};
  const next = (k) => { const v = fill[k]; if (!Array.isArray(v)) return v; const i = used[k] = (used[k] ?? -1) + 1; return v[Math.min(i, v.length - 1)]; };
  const keys = Object.keys(fill).sort((a, b) => b.length - a.length);
  const walk = (x) => {
    if (typeof x === 'string') { let s = x; for (const k of keys) while (s.includes(k)) s = s.replace(k, () => next(k)); return s; }
    if (Array.isArray(x)) return x.map(walk);
    if (x && typeof x === 'object') return Object.fromEntries(Object.entries(x).map(([k, v]) => [k, walk(v)]));
    return x;
  };
  return walk(value);
}

function registerKits(api, { getDb, HttpError, createFunnel, upsertContact, logEvent, billing }) {
  const db = () => getDb();
  const unlocked = (user) => !billing.enabled() || ['active', 'comped', 'past_due'].includes(user.plan_status);

  api.get('/kits', async (req, res) => {
    const installed = (await db().all("SELECT DISTINCT meta FROM events WHERE account_id = ? AND type = 'note' AND meta LIKE '%\"kit\"%'", req.accountId).catch(() => []))
      .map((r) => { try { return JSON.parse(r.meta).kit; } catch { return null; } }).filter(Boolean);
    const examples = (await db().get("SELECT COUNT(*)::int AS n FROM contacts WHERE account_id = ? AND tags LIKE '%\"example\"%'", req.accountId)).n;
    res.json({ unlocked: unlocked(req.user), examples, kits: KITS.map((k) => ({ key: k.key, label: k.label, blurb: k.blurb, color: k.color, installed: installed.includes(k.key),
      has: { website: Boolean(k.site), flows: k.funnels.map((f) => f.name), products: k.products.map((p) => p.name), booking: Boolean(k.booking), people: k.people.length } })) });
  });

  api.post('/kits/:key/install', async (req, res) => {
    const kit = KITS.find((k) => k.key === req.params.key);
    if (!kit) throw new HttpError(404, 'Kit not found');
    if (!unlocked(req.user)) throw new HttpError(402, 'Business kits come with a paid plan. Choose a plan in Settings to unlock all ten.');
    const role = await db().get('SELECT role FROM memberships WHERE user_id = ? AND account_id = ?', req.user.id, req.accountId);
    if (role?.role !== 'owner') throw new HttpError(403, 'Only the business owner can add a kit');
    const acct = await db().get('SELECT * FROM accounts WHERE id = ?', req.accountId);
    const tz = (() => { try { return JSON.parse(acct.booking || '{}').tz; } catch { return null; } })() || 'America/New_York';

    // The look and how the business works, where the owner hasn't set them already.
    // Colours: each page keeps its template's designed look (or the owner's own brand colour, if set).
    if (!acct.business_type || acct.business_type === 'other') await db().run('UPDATE accounts SET business_type = ? WHERE id = ?', kit.business_type, acct.id);
    if (kit.booking && !acct.booking) {
      const { cleanSettings } = require('./bookings');
      await db().run('UPDATE accounts SET booking = ? WHERE id = ?', JSON.stringify(cleanSettings({ tz, notice_hours: 12, horizon_days: 21, ...kit.booking })), acct.id);
    }
    if (kit.ai) {
      let s = {}; try { s = JSON.parse(acct.ai_settings || '{}'); } catch { /* new */ }
      if (!s.notes) await db().run('UPDATE accounts SET ai_settings = ? WHERE id = ?', JSON.stringify({ ...s, goal: kit.ai.goal, notes: kit.ai.notes }), acct.id);
    }
    // Products first, so pages can sell them.
    const made = { products: [], flows: [], people: 0 };
    let sellId = null;
    for (const p of kit.products) {
      const r = await db().get(`INSERT INTO products (account_id, name, description, price_cents, currency, billing, ships, shipping_cents)
        VALUES (?, ?, ?, ?, 'usd', ?, ?, ?) RETURNING id`, acct.id, p.name, p.description || '', Math.round(p.price * 100), p.billing || 'one_time', p.ships ? 1 : 0, Math.round((p.shipping || 0) * 100));
      made.products.push(p.name);
      if (p.sell) sellId = r.id;
    }
    // Pages: the website and the flows, with every sample word filled in.
    const { SITE_TEMPLATES } = require('./sites');
    const { TEMPLATES } = require('./templates');
    const build = async (name, key, fill, copy, opts) => {
      const templates = opts?.kind === 'website' ? SITE_TEMPLATES : TEMPLATES;
      const base = templates[key];
      fill = { ...story(kit.about), ...(fill || {}) };
      const filled = { ...base, steps: () => fillAll(base.steps(), fill) };
      const out = await createFunnel(acct.id, name, key, copy || null, { ...(opts || {}), templates: { ...templates, [key]: filled } });
      // Follow-up emails get the same words.
      for (const wid of out.workflows || []) {
        const w = await db().get('SELECT graph FROM workflows WHERE id = ?', wid);
        if (w && fill) await db().run('UPDATE workflows SET graph = ? WHERE id = ?', JSON.stringify(fillAll(JSON.parse(w.graph || '{}'), fill)), wid);
      }
      return out;
    };
    if (kit.site) { await build(kit.site.name, kit.site.template, kit.site.fill, null, { kind: 'website' }); made.flows.push(kit.site.name); }
    for (const f of kit.funnels) {
      const out = await build(f.name, f.template, f.fill, f.copy);
      const steps = await db().all('SELECT id, blocks FROM funnel_steps WHERE funnel_id = ?', out.id);
      for (const s of steps) {
        let blocks = JSON.parse(s.blocks || '[]'), changed = false;
        for (const b of blocks) {
          if (b.type === 'pricing' && sellId) { b.productId = sellId; changed = true; }
          if (b.type === 'webinar' && f.webinar) { Object.assign(b, f.webinar, { when: nextWeekday(4, 19, tz), tz }); changed = true; }
        }
        if (changed) await db().run('UPDATE funnel_steps SET blocks = ? WHERE id = ?', JSON.stringify(blocks), s.id);
        blocks = null;
      }
      made.flows.push(f.name);
    }
    // Example people, so every screen has something in it. Tagged "example"; removed in one click.
    for (const [first, last, what] of kit.people) {
      const c = await upsertContact(db(), acct.id, { email: `${first}.${last}.${kit.key}@example.com`.toLowerCase(), first_name: first, last_name: last, tags: ['example'], source: 'kit', entry: `Example from the ${kit.label} kit` });
      await logEvent(db(), acct.id, { person_id: c.id, type: 'note', source: 'kit', meta: { note: `${what} (example person: delete any time)` } });
      made.people++;
    }
    await logEvent(db(), acct.id, { type: 'note', source: 'kit', meta: { kit: kit.key, note: `Added the ${kit.label} kit` } }).catch(() => {});
    res.status(201).json({ ok: true, kit: kit.key, ...made });
  });

  // Remove the example people (and only them).
  api.delete('/kits/examples', async (req, res) => {
    const r = await db().all("DELETE FROM contacts WHERE account_id = ? AND tags LIKE '%\"example\"%' AND email LIKE '%@example.com' RETURNING id", req.accountId);
    res.json({ removed: r.length });
  });
}

module.exports = { KITS, registerKits, fillAll, story };
