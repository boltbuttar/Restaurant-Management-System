-- =============================================================================
-- Demo seed data. FICTIONAL: "Lumen Kitchen" does not exist; the address is
-- made up and the phone number is in the 555-01xx range reserved for fiction.
-- Staff accounts are created by `npm run seed:staff` (needs the Auth API).
-- Safe to re-run: everything is keyed by fixed ids / slugs.
-- =============================================================================

insert into public.locations (id, name, slug, phone, email, address_line1, city, region, postal_code,
                              latitude, longitude, timezone, tax_rate_bps, service_charge_bps, settings)
values ('00000000-0000-4000-8000-000000000001', 'Lumen Kitchen', 'lumen-kitchen', '+15125550142',
        'hello@lumenkitchen.test', '512 Lumen Way', 'Austin', 'TX', '78701', 30.267153, -97.743057,
        'America/Chicago', 825, 0,
        '{"lateOrderMinutes": 15, "slotIntervalMinutes": 15, "turnTimes": {"2": 90, "4": 105, "6": 120}}')
on conflict (id) do nothing;

-- Hours: Tue-Thu 11-22, Fri-Sat 11-23, Sun 10-21 (brunch), closed Monday.
delete from public.opening_hours where location_id = '00000000-0000-4000-8000-000000000001';
insert into public.opening_hours (location_id, weekday, opens_at, closes_at)
select '00000000-0000-4000-8000-000000000001', d, o, c
  from (values (0, '10:00'::time, '21:00'::time), (2, '11:00', '22:00'), (3, '11:00', '22:00'),
               (4, '11:00', '22:00'), (5, '11:00', '23:00'), (6, '11:00', '23:00')) as h(d, o, c);

insert into public.closures (location_id, closed_on, reason) values
  ('00000000-0000-4000-8000-000000000001', '2026-12-25', 'Christmas Day'),
  ('00000000-0000-4000-8000-000000000001', '2027-01-01', 'New Year''s Day')
on conflict do nothing;

-- ---------------------------------------------------------------------------
-- Categories
-- ---------------------------------------------------------------------------
insert into public.menu_categories (location_id, name, slug, description, sort) values
  ('00000000-0000-4000-8000-000000000001', 'Antipasti', 'antipasti', 'Italian small plates to start.', 1),
  ('00000000-0000-4000-8000-000000000001', 'Pizza', 'pizza', 'Blistered crust, baked to order.', 2),
  ('00000000-0000-4000-8000-000000000001', 'Pasta & Mains', 'pasta-mains', 'Italian classics, cooked to order.', 3),
  ('00000000-0000-4000-8000-000000000001', 'Dolci', 'dolci', 'Italian desserts.', 4),
  ('00000000-0000-4000-8000-000000000001', 'Caffè & Aperitivo', 'caffe-aperitivo', null, 5),
  ('00000000-0000-4000-8000-000000000001', 'Starters', 'starters', 'Small plates to share.', 10),
  ('00000000-0000-4000-8000-000000000001', 'Burgers & Sandwiches', 'burgers-sandwiches', 'Smash burgers on house brioche, served with a pickle.', 20),
  ('00000000-0000-4000-8000-000000000001', 'Bowls & Salads', 'bowls-salads', 'Seasonal produce from Texas farms.', 30),
  ('00000000-0000-4000-8000-000000000001', 'Meals', 'meals', 'A main, a side and a drink.', 40),
  ('00000000-0000-4000-8000-000000000001', 'Sides', 'sides', null, 50),
  ('00000000-0000-4000-8000-000000000001', 'Desserts', 'desserts', null, 60),
  ('00000000-0000-4000-8000-000000000001', 'Drinks', 'drinks', 'House sodas, coffee and local beer.', 70)
on conflict (location_id, slug) do nothing;

-- ---------------------------------------------------------------------------
-- Items
-- ---------------------------------------------------------------------------
with c as (select id, slug from public.menu_categories
            where location_id = '00000000-0000-4000-8000-000000000001')
insert into public.menu_items (location_id, category_id, name, slug, description, price_cents,
                               allergens, dietary_tags, calories, is_combo, prep_station, sort)
select '00000000-0000-4000-8000-000000000001', c.id, v.name, v.slug, v.description, v.price,
       v.allergens::text[], v.tags::text[], v.cal, v.combo, v.station, v.sort
  from (values
    ('antipasti', 'Ricotta & Tomato Bruschetta', 'ricotta-bruschetta', 'Grilled sourdough, whipped ricotta, blistered tomatoes, basil.', 1200, '{milk,wheat}', '{vegetarian}', 340, false, 'cold', 10),
    ('antipasti', 'Truffle Arancini', 'truffle-arancini', 'Crisp risotto balls, mushroom cream, black truffle, parmesan.', 1500, '{milk,eggs,wheat}', '{}', 520, false, 'fryer', 20),
    ('antipasti', 'Caprese', 'caprese', 'Baby mozzarella, cherry tomatoes, spinach, herbs.', 1350, '{milk}', '{vegetarian,gluten_free}', 310, false, 'cold', 30),
    ('antipasti', 'Polpette al Sugo', 'polpette-al-sugo', 'Two large meatballs, tomato sauce, melted mozzarella.', 1550, '{milk,eggs,wheat}', '{}', 610, false, 'kitchen', 40),
    ('pizza', 'Pizza Margherita', 'pizza-margherita', 'San Marzano tomatoes, mozzarella, basil.', 1800, '{milk,wheat}', '{vegetarian}', 860, false, 'kitchen', 10),
    ('pizza', 'Pizza Contadina', 'pizza-contadina', 'Sausage, sweet peppers, onion, cherry tomatoes, mozzarella.', 2000, '{milk,wheat}', '{}', 990, false, 'kitchen', 20),
    ('pasta-mains', 'Spaghetti alla Carbonara', 'spaghetti-carbonara', 'Guanciale, egg yolk, pecorino, black pepper.', 2300, '{milk,eggs,wheat}', '{}', 780, false, 'kitchen', 10),
    ('pasta-mains', 'Spaghetti, Pancetta & Chili', 'spaghetti-pancetta-chili', 'Crisp pancetta, garlic, dried chili, olive oil, parsley.', 2200, '{wheat}', '{spicy}', 740, false, 'kitchen', 20),
    ('pasta-mains', 'Pappardelle al Ragù', 'pappardelle-ragu', 'Wide ribbons, slow-cooked meat sauce, parmesan.', 2500, '{milk,eggs,wheat}', '{}', 820, false, 'kitchen', 30),
    ('pasta-mains', 'Lasagna Bolognese', 'lasagna-bolognese', 'Layered pasta, meat sauce, béchamel, golden top.', 2400, '{milk,eggs,wheat}', '{}', 890, false, 'kitchen', 40),
    ('pasta-mains', 'Chanterelle Ravioli', 'chanterelle-ravioli', 'Filled with ricotta, sautéed chanterelles, sage butter.', 2700, '{milk,eggs,wheat}', '{vegetarian}', 680, false, 'kitchen', 50),
    ('pasta-mains', 'Truffle Gnocchi', 'truffle-gnocchi', 'Potato gnocchi, parmesan cream, shaved black truffle.', 2900, '{milk,eggs,wheat}', '{}', 760, false, 'kitchen', 60),
    ('pasta-mains', 'Pumpkin Risotto', 'pumpkin-risotto', 'Carnaroli rice, roasted pumpkin, saffron, parmesan.', 2400, '{milk}', '{gluten_free}', 640, false, 'kitchen', 70),
    ('pasta-mains', 'Braised Lamb Shank', 'braised-lamb-shank', 'Red wine sauce, gremolata, parmesan risotto.', 3600, '{milk}', '{gluten_free}', 1050, false, 'kitchen', 80),
    ('dolci', 'Tiramisù', 'tiramisu', 'Espresso-soaked ladyfingers, mascarpone, cocoa.', 1100, '{milk,eggs,wheat}', '{vegetarian}', 450, false, 'dessert', 10),
    ('dolci', 'Panna Cotta', 'panna-cotta', 'Vanilla cream, red berry sauce.', 1000, '{milk}', '{gluten_free}', 380, false, 'dessert', 20),
    ('dolci', 'Cannoli', 'cannoli', 'Crisp shells, sweet ricotta, powdered sugar.', 950, '{milk,eggs,wheat}', '{vegetarian}', 410, false, 'dessert', 30),
    ('caffe-aperitivo', 'Espresso', 'espresso', 'Short, dark and Italian-style.', 400, '{}', '{vegan,gluten_free}', 5, false, 'bar', 10),
    ('caffe-aperitivo', 'Lumen Spritz', 'lumen-spritz', 'Bitter orange aperitivo, sparkling wine, citrus. 21+ with ID.', 1300, '{}', '{}', 190, false, 'bar', 20),
    ('starters', 'Charred Street Corn', 'charred-street-corn', 'Cotija, lime crema, tajín.', 899, '{milk}', '{vegetarian,gluten_free}', 410, false, 'grill', 10),
    ('starters', 'Crispy Brussels Sprouts', 'crispy-brussels-sprouts', 'Hot honey, toasted pecans.', 1099, '{tree_nuts}', '{vegetarian}', 380, false, 'fryer', 20),
    ('starters', 'Smoked Queso', 'smoked-queso', 'Brisket-smoked cheese dip, warm tortilla chips.', 1149, '{milk}', '{vegetarian,gluten_free}', 620, false, 'kitchen', 30),
    ('starters', 'Buttermilk Wings', 'buttermilk-wings', 'Eight wings, choice of sauce.', 1399, '{milk,eggs,wheat}', '{}', 780, false, 'fryer', 40),
    ('burgers-sandwiches', 'Lumen Smash Burger', 'lumen-smash-burger', 'Two smashed patties, American cheese, onion jam, house sauce.', 1499, '{milk,eggs,wheat,sesame}', '{}', 980, false, 'grill', 10),
    ('burgers-sandwiches', 'Hot Chicken Sandwich', 'hot-chicken-sandwich', 'Nashville-style thigh, slaw, pickles.', 1449, '{milk,eggs,wheat}', '{spicy}', 890, false, 'fryer', 20),
    ('burgers-sandwiches', 'Brisket Melt', 'brisket-melt', 'Chopped brisket, provolone, pickled jalapeño on sourdough.', 1599, '{milk,wheat}', '{}', 940, false, 'grill', 30),
    ('burgers-sandwiches', 'Garden Burger', 'garden-burger', 'Black bean and roasted beet patty, avocado, sprouts.', 1399, '{wheat,soy,sesame}', '{vegan}', 640, false, 'grill', 40),
    ('bowls-salads', 'Harvest Grain Bowl', 'harvest-grain-bowl', 'Farro, roasted squash, kale, tahini dressing.', 1349, '{sesame,wheat}', '{vegan}', 590, false, 'cold', 10),
    ('bowls-salads', 'Texas Cobb', 'texas-cobb', 'Smoked chicken, bacon, egg, avocado, blue cheese.', 1499, '{milk,eggs}', '{gluten_free}', 720, false, 'cold', 20),
    ('bowls-salads', 'Citrus Shrimp Bowl', 'citrus-shrimp-bowl', 'Gulf shrimp, cilantro rice, mango salsa.', 1699, '{shellfish}', '{gluten_free,dairy_free}', 610, false, 'grill', 30),
    ('meals', 'Smash Burger Meal', 'smash-burger-meal', 'Lumen Smash Burger with a side and a drink.', 1999, '{milk,eggs,wheat,sesame}', '{}', null, true, 'grill', 10),
    ('meals', 'Hot Chicken Meal', 'hot-chicken-meal', 'Hot Chicken Sandwich with a side and a drink.', 1949, '{milk,eggs,wheat}', '{spicy}', null, true, 'fryer', 20),
    ('sides', 'Hand-cut Fries', 'hand-cut-fries', 'Sea salt, rosemary.', 499, '{}', '{vegan,gluten_free}', 420, false, 'fryer', 10),
    ('sides', 'Sweet Potato Fries', 'sweet-potato-fries', 'Chipotle aioli.', 599, '{eggs}', '{vegetarian,gluten_free}', 460, false, 'fryer', 20),
    ('sides', 'Mac & Cheese', 'mac-and-cheese', 'Three cheeses, toasted crumbs.', 699, '{milk,wheat}', '{vegetarian}', 540, false, 'kitchen', 30),
    ('sides', 'Side Salad', 'side-salad', 'Little gem, radish, herb vinaigrette.', 499, '{}', '{vegan,gluten_free}', 120, false, 'cold', 40),
    ('desserts', 'Pecan Pie Slice', 'pecan-pie-slice', 'Bourbon caramel, whipped cream.', 799, '{milk,eggs,wheat,tree_nuts}', '{vegetarian}', 560, false, 'dessert', 10),
    ('desserts', 'Soft-serve Sundae', 'soft-serve-sundae', 'Vanilla soft-serve, hot fudge, peanuts.', 649, '{milk,peanuts}', '{vegetarian,gluten_free}', 480, false, 'dessert', 20),
    ('drinks', 'House Lemonade', 'house-lemonade', 'Fresh-squeezed, lightly sweet.', 399, '{}', '{vegan,gluten_free}', 140, false, 'bar', 10),
    ('drinks', 'Prickly Pear Soda', 'prickly-pear-soda', 'House-made syrup, sparkling water.', 449, '{}', '{vegan,gluten_free}', 110, false, 'bar', 20),
    ('drinks', 'Cold Brew', 'cold-brew', 'Local beans, 18-hour steep.', 499, '{}', '{vegan,gluten_free}', 5, false, 'bar', 30),
    ('drinks', 'Local Draft Beer', 'local-draft-beer', 'Rotating Austin brewery, 16 oz. 21+ with ID.', 799, '{wheat}', '{vegan}', 200, false, 'bar', 40)
  ) as v(cat, name, slug, description, price, allergens, tags, cal, combo, station, sort)
  join c on c.slug = v.cat
on conflict (location_id, slug) do nothing;

-- ---------------------------------------------------------------------------
-- Modifier groups and options (fixed ids so the seed is re-runnable)
-- ---------------------------------------------------------------------------
insert into public.modifier_groups (id, location_id, name, min_select, max_select) values
  ('00000000-0000-4000-8000-0000000000a1', '00000000-0000-4000-8000-000000000001', 'Burger add-ons', 0, 5),
  ('00000000-0000-4000-8000-0000000000a2', '00000000-0000-4000-8000-000000000001', 'Wing sauce', 1, 1),
  ('00000000-0000-4000-8000-0000000000a3', '00000000-0000-4000-8000-000000000001', 'Choose a side', 1, 1),
  ('00000000-0000-4000-8000-0000000000a4', '00000000-0000-4000-8000-000000000001', 'Choose a drink', 1, 1),
  ('00000000-0000-4000-8000-0000000000a5', '00000000-0000-4000-8000-000000000001', 'Size', 1, 1),
  ('00000000-0000-4000-8000-0000000000a6', '00000000-0000-4000-8000-000000000001', 'Add protein', 0, 1)
on conflict (id) do nothing;

insert into public.modifier_options (group_id, name, price_delta_cents, sort)
select g::uuid, n, p, s from (values
  ('00000000-0000-4000-8000-0000000000a1', 'Extra patty', 399, 10),
  ('00000000-0000-4000-8000-0000000000a1', 'Bacon', 249, 20),
  ('00000000-0000-4000-8000-0000000000a1', 'Extra cheese', 149, 30),
  ('00000000-0000-4000-8000-0000000000a1', 'Fried egg', 199, 40),
  ('00000000-0000-4000-8000-0000000000a1', 'Gluten-free bun', 200, 50),
  ('00000000-0000-4000-8000-0000000000a2', 'Classic buffalo', 0, 10),
  ('00000000-0000-4000-8000-0000000000a2', 'Hot honey', 0, 20),
  ('00000000-0000-4000-8000-0000000000a2', 'Lemon pepper dry rub', 0, 30),
  ('00000000-0000-4000-8000-0000000000a3', 'Hand-cut Fries', 0, 10),
  ('00000000-0000-4000-8000-0000000000a3', 'Sweet Potato Fries', 100, 20),
  ('00000000-0000-4000-8000-0000000000a3', 'Side Salad', 0, 30),
  ('00000000-0000-4000-8000-0000000000a3', 'Mac & Cheese', 200, 40),
  ('00000000-0000-4000-8000-0000000000a4', 'House Lemonade', 0, 10),
  ('00000000-0000-4000-8000-0000000000a4', 'Prickly Pear Soda', 50, 20),
  ('00000000-0000-4000-8000-0000000000a4', 'Cold Brew', 100, 30),
  ('00000000-0000-4000-8000-0000000000a5', 'Regular', 0, 10),
  ('00000000-0000-4000-8000-0000000000a5', 'Large', 200, 20),
  ('00000000-0000-4000-8000-0000000000a6', 'Grilled chicken', 400, 10),
  ('00000000-0000-4000-8000-0000000000a6', 'Gulf shrimp', 600, 20),
  ('00000000-0000-4000-8000-0000000000a6', 'Smoked tofu', 300, 30)
) as o(g, n, p, s)
where not exists (select 1 from public.modifier_options x where x.group_id = o.g::uuid and x.name = o.n);

-- Attach groups to items
insert into public.menu_item_modifier_groups (item_id, group_id, sort)
select i.id, g::uuid, s
  from (values
    ('lumen-smash-burger', '00000000-0000-4000-8000-0000000000a1', 10),
    ('brisket-melt',       '00000000-0000-4000-8000-0000000000a1', 10),
    ('garden-burger',      '00000000-0000-4000-8000-0000000000a1', 10),
    ('buttermilk-wings',   '00000000-0000-4000-8000-0000000000a2', 10),
    ('smash-burger-meal',  '00000000-0000-4000-8000-0000000000a1', 10),
    ('smash-burger-meal',  '00000000-0000-4000-8000-0000000000a3', 20),
    ('smash-burger-meal',  '00000000-0000-4000-8000-0000000000a4', 30),
    ('hot-chicken-meal',   '00000000-0000-4000-8000-0000000000a3', 10),
    ('hot-chicken-meal',   '00000000-0000-4000-8000-0000000000a4', 20),
    ('hand-cut-fries',     '00000000-0000-4000-8000-0000000000a5', 10),
    ('house-lemonade',     '00000000-0000-4000-8000-0000000000a5', 10),
    ('cold-brew',          '00000000-0000-4000-8000-0000000000a5', 10),
    ('harvest-grain-bowl', '00000000-0000-4000-8000-0000000000a6', 10),
    ('texas-cobb',         '00000000-0000-4000-8000-0000000000a6', 10)
  ) as m(slug, g, s)
  join public.menu_items i on i.slug = m.slug and i.location_id = '00000000-0000-4000-8000-000000000001'
on conflict do nothing;

-- ---------------------------------------------------------------------------
-- Happy hour: Tue-Fri 3-6pm, drinks and two starters discounted
-- ---------------------------------------------------------------------------
insert into public.menu_schedules (id, location_id, name, weekdays, start_time, end_time) values
  ('00000000-0000-4000-8000-0000000000b1', '00000000-0000-4000-8000-000000000001', 'Happy Hour',
   '{2,3,4,5}', '15:00', '18:00')
on conflict (id) do nothing;

insert into public.schedule_prices (schedule_id, item_id, price_cents)
select '00000000-0000-4000-8000-0000000000b1', i.id, p
  from (values ('local-draft-beer', 500), ('prickly-pear-soda', 300),
               ('charred-street-corn', 699), ('smoked-queso', 899)) as h(slug, p)
  join public.menu_items i on i.slug = h.slug and i.location_id = '00000000-0000-4000-8000-000000000001'
on conflict do nothing;

-- ---------------------------------------------------------------------------
-- Reservation rules and a 13-table floor (grid is 24 x 16 cells)
-- ---------------------------------------------------------------------------
update public.locations
   set settings = '{"reservations": {"enabled": true, "leadMinutes": 60, "horizonDays": 60, "slotMinutes": 15,
                     "autoConfirmMaxParty": 6, "maxCoversPerSlot": 24, "lastSeatingMinutes": 60},
                     "tableOrdering": true, "onlineWaitlist": true}'::jsonb || settings
 where id = '00000000-0000-4000-8000-000000000001';

insert into public.dining_tables (id, location_id, label, area, seats_min, seats_max, shape, x, y, w, h)
select ('00000000-0000-4000-8000-0000000001' || lpad(n::text, 2, '0'))::uuid, '00000000-0000-4000-8000-000000000001',
       label, area, smin, smax, shape, x, y, w, h
  from (values
    (1,  '1',  'Main room', 1, 2, 'round',  1, 1, 3, 3), (2,  '2',  'Main room', 1, 2, 'round',  5, 1, 3, 3),
    (3,  '3',  'Main room', 1, 2, 'round',  9, 1, 3, 3), (4,  '4',  'Main room', 2, 4, 'square', 1, 6, 3, 3),
    (5,  '5',  'Main room', 2, 4, 'square', 5, 6, 3, 3), (6,  '6',  'Main room', 2, 4, 'square', 9, 6, 3, 3),
    (7,  '7',  'Main room', 4, 6, 'square', 1, 11, 5, 3), (8, '8',  'Main room', 4, 6, 'square', 7, 11, 5, 3),
    (9,  '9',  'Main room', 6, 10, 'square', 14, 11, 8, 3),
    (10, 'P1', 'Patio', 1, 2, 'round', 15, 1, 3, 3), (11, 'P2', 'Patio', 1, 2, 'round', 20, 1, 3, 3),
    (12, 'P3', 'Patio', 2, 4, 'square', 15, 6, 3, 3), (13, 'P4', 'Patio', 2, 4, 'square', 20, 6, 3, 3)
  ) as t(n, label, area, smin, smax, shape, x, y, w, h)
on conflict (id) do nothing;

-- ---------------------------------------------------------------------------
-- Website details and two sample blog posts. No testimonials: only real
-- quotes from real guests belong there (US FTC rules on fake reviews).
-- ---------------------------------------------------------------------------
update public.locations
   set settings = jsonb_build_object('website', jsonb_build_object(
         'headline', 'Italian classics, Texas comfort.',
         'intro', 'Pasta, pizza and slow-cooked mains next to our smash burgers on Lumen Way. Choose your own table, or order ahead for pickup.',
         'about', E'Lumen Kitchen is a neighborhood restaurant on Lumen Way in downtown Austin. We cook two kitchens side by side: Italian pasta, pizza and slow-cooked mains, and the Texas food we grew up with, like smash burgers, fried chicken and vegetables that get the same attention as the meat.\n\n## How we cook\n\nAlmost everything starts in our own kitchen in the morning. We keep the menu short so we can make each dish well, and we take things off when an ingredient isn''t good enough that day.\n\n## Come as you are\n\nBring the kids, bring the team, or sit at the counter with a book. Walk-ins are always welcome, and bigger groups can [reserve a table](/reserve).',
         'cuisines', jsonb_build_array('Italian', 'American'),
         'priceRange', '$$$')) || settings
 where id = '00000000-0000-4000-8000-000000000001';

insert into public.blog_posts (location_id, slug, title, excerpt, body, author, published_at) values
  ('00000000-0000-4000-8000-000000000001', 'how-we-smash-a-burger', 'How we smash a burger',
   'A hot griddle, a cold patty and about two minutes. The steps behind the Lumen Smash Burger.',
   E'The **Lumen Smash Burger** starts with a very hot griddle and two small balls of cold beef.\n\n## Press once, then leave it alone\n\nWe press each patty flat in the first few seconds. After that, nobody touches it. Moving the meat breaks the crust before it forms.\n\n## What goes on top\n\n- American cheese, added while the second side cooks\n- Onion jam, cooked low for most of the afternoon\n- House sauce on both halves of a toasted brioche bun\n\n## Eat it soon\n\nA thin patty cools fast. If you order ahead, pick an arrival time you can keep and we will have it ready then. [Order for pickup](/order-online).',
   'The Lumen Kitchen team', '2026-12-01 15:00+00'),
  ('00000000-0000-4000-8000-000000000001', 'bringing-a-big-group', 'Bringing a big group? Start here',
   'How to book for a larger party, order food ahead, and split the bill by order.',
   E'Dinner for eight is fun. Waiting for eight seats is not. A little planning helps.\n\n## Book early\n\nYou can [reserve a table](/reserve) up to 60 days ahead. We confirm parties of more than six by hand, so you will get a second email once your table is set.\n\n## Order before you arrive\n\nYour confirmation email has a link to your booking. Use it to add food, and the kitchen starts when you sit down.\n\n## Paying\n\nEveryone can order from their own phone with the code on the table. All orders land on one bill, and each order can be paid separately.',
   'The Lumen Kitchen team', '2026-12-08 15:00+00')
on conflict (location_id, slug) do nothing;
