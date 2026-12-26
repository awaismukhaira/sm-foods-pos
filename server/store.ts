import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {
  DEFAULT_GAME_WEIGHTS,
  PLINKO_SLOTS,
  type CustomerRecord,
  type DailySpinRecord,
  type MenuCategory,
  type MenuItem,
  type OrderItemRecord,
  type OrderRecord,
  type OrderStatus,
  type RestaurantSettings,
} from '../src/types.ts';

interface AdminAuthState {
  passwordSalt: string;
  passwordHash: string;
  isDefaultPassword: boolean;
  updatedAt: string;
}

export interface DatabaseSchema {
  version: number;
  nextOrderSeq: number;
  customers: CustomerRecord[];
  dailySpins: DailySpinRecord[];
  menuCategories: MenuCategory[];
  menuItems: MenuItem[];
  orders: OrderRecord[];
  settings: RestaurantSettings;
  adminAuth: AdminAuthState;
}

const DATA_DIR = path.resolve(process.cwd(), 'data');
const DB_FILE = path.join(DATA_DIR, 'qr-ordering-db.json');

export function hashPassword(password: string, saltHex?: string): { salt: string; hash: string } {
  const salt = saltHex || crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(password, salt, 64).toString('hex');
  return { salt, hash };
}

export function verifyPassword(password: string, auth: AdminAuthState): boolean {
  try {
    const derived = crypto.scryptSync(password, auth.passwordSalt, 64);
    const stored = Buffer.from(auth.passwordHash, 'hex');
    if (derived.length !== stored.length) return false;
    return crypto.timingSafeEqual(derived, stored);
  } catch {
    return false;
  }
}

export function normalizePhone(raw: string): string {
  const trimmed = String(raw || '').trim();
  const digits = trimmed.replace(/\D/g, '');
  if (digits.length < 10 || digits.length > 15) return '';
  return digits;
}

export function getRestaurantDate(timezone: string): string {
  try {
    return new Intl.DateTimeFormat('en-CA', {
      timeZone: timezone || 'Asia/Karachi',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(new Date());
  } catch {
    return new Date().toISOString().slice(0, 10);
  }
}

function makeId(prefix: string): string {
  return `${prefix}_${crypto.randomBytes(6).toString('hex')}`;
}

export function generateClaimCode(existingCodes: Set<string>): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  for (let attempt = 0; attempt < 100; attempt++) {
    const bytes = crypto.randomBytes(6);
    let body = '';
    for (let i = 0; i < 6; i++) {
      body += alphabet[bytes[i] % alphabet.length];
    }
    const code = `SM-${body}`;
    if (!existingCodes.has(code)) return code;
  }
  return `SM-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
}

function seedMenuData(): { categories: MenuCategory[]; items: MenuItem[] } {
  const now = new Date().toISOString();
  const categories: MenuCategory[] = [
    { id: 'cat_pizza', name: 'Pizza', sortOrder: 1, createdAt: now },
    { id: 'cat_burgers', name: 'Burgers', sortOrder: 2, createdAt: now },
    { id: 'cat_pasta', name: 'Pasta', sortOrder: 3, createdAt: now },
    { id: 'cat_wraps', name: 'Wraps & Sandwiches', sortOrder: 4, createdAt: now },
    { id: 'cat_sides', name: 'Wings & Fries', sortOrder: 5, createdAt: now },
    { id: 'cat_drinks', name: 'Drinks & Desserts', sortOrder: 6, createdAt: now },
    { id: 'cat_deals', name: 'Value Deals', sortOrder: 7, createdAt: now },
  ];

  const items: MenuItem[] = [
    // Pizza
    {
      id: 'item_pz_tikka_m',
      categoryId: 'cat_pizza',
      name: 'Chicken Tikka Pizza',
      description: 'Char-grilled tikka chicken, mozzarella, red onions, and fresh herbs on stone-baked dough.',
      price: 950,
      size: 'Medium',
      imageUrl: '/menu-images/pizza.jpg',
      isAvailable: true,
      createdAt: now,
    },
    {
      id: 'item_pz_fajita_l',
      categoryId: 'cat_pizza',
      name: 'Fajita Sicilian Pizza',
      description: 'Spiced fajita chicken, bell peppers, jalapenos, olives, and bubbling golden cheese.',
      price: 1350,
      size: 'Large',
      imageUrl: '/menu-images/pizza.jpg',
      isAvailable: true,
      createdAt: now,
    },
    {
      id: 'item_pz_malai_m',
      categoryId: 'cat_pizza',
      name: 'Malai Boti Special Pizza',
      description: 'Creamy malai boti chunks, smoky garlic sauce swirl, sweet corn, and double mozzarella.',
      price: 1100,
      size: 'Medium',
      imageUrl: '/menu-images/pizza.jpg',
      isAvailable: true,
      createdAt: now,
    },
    {
      id: 'item_pz_crown_l',
      categoryId: 'cat_pizza',
      name: 'SM Crown Crust Pizza',
      description: 'Signature kabab-stuffed crown crust layered with spiced chicken, mushrooms, and special dip.',
      price: 1600,
      size: 'Large',
      imageUrl: '/menu-images/pizza.jpg',
      isAvailable: true,
      createdAt: now,
    },
    {
      id: 'item_pz_bbq_s',
      categoryId: 'cat_pizza',
      name: 'Smoky B.B.Q Pizza',
      description: 'Personal pan pizza with hickory BBQ glazed chicken, red onions, and cheddar blend.',
      price: 499,
      size: 'Small',
      imageUrl: '/menu-images/pizza.jpg',
      isAvailable: true,
      createdAt: now,
    },

    // Burgers
    {
      id: 'item_bg_zinger',
      categoryId: 'cat_burgers',
      name: 'Crispy Zinger Burger',
      description: 'Golden buttermilk fried chicken thigh, melted cheddar, crisp lettuce, and chipotle mayo on brioche.',
      price: 400,
      size: 'Single',
      imageUrl: '/menu-images/burger.jpg',
      isAvailable: true,
      createdAt: now,
    },
    {
      id: 'item_bg_tower',
      categoryId: 'cat_burgers',
      name: 'Tower Burger',
      description: 'Crispy zinger fillet stacked with a golden hash brown, double cheese, and house garlic sauce.',
      price: 500,
      size: 'Regular',
      imageUrl: '/menu-images/burger.jpg',
      isAvailable: true,
      createdAt: now,
    },
    {
      id: 'item_bg_double',
      categoryId: 'cat_burgers',
      name: 'Mughlai Double Decker',
      description: 'Twin spiced patties, roasted mughlai cream sauce, melted cheese slices, and pickled onions.',
      price: 600,
      size: 'Large',
      imageUrl: '/menu-images/burger.jpg',
      isAvailable: true,
      createdAt: now,
    },
    {
      id: 'item_bg_chapli',
      categoryId: 'cat_burgers',
      name: 'Chapli Kabab Burger',
      description: 'Juicy seared chapli patty infused with crushed coriander, mint chutney, and toasted sesame bun.',
      price: 400,
      size: 'Regular',
      imageUrl: '/menu-images/burger.jpg',
      isAvailable: true,
      createdAt: now,
    },

    // Pasta
    {
      id: 'item_ps_baked_m',
      categoryId: 'cat_pasta',
      name: 'Oven Baked Creamy Pasta',
      description: 'Al dente penne folded in rich garlic alfredo sauce with grilled chicken and torched cheese.',
      price: 450,
      size: 'Medium',
      imageUrl: '/menu-images/pasta.jpg',
      isAvailable: true,
      createdAt: now,
    },
    {
      id: 'item_ps_crunchy_l',
      categoryId: 'cat_pasta',
      name: 'Crunchy Chicken Pasta',
      description: 'Topped with crispy spiced chicken tenders, jalapeños, creamy white sauce, and mozzarella.',
      price: 700,
      size: 'Large',
      imageUrl: '/menu-images/pasta.jpg',
      isAvailable: true,
      createdAt: now,
    },
    {
      id: 'item_ps_mushroom_l',
      categoryId: 'cat_pasta',
      name: 'Mushroom Olive Pasta',
      description: 'Roasted wild mushrooms, sliced black olives, oregano, and smoked chicken baked to perfection.',
      price: 750,
      size: 'Large',
      imageUrl: '/menu-images/pasta.jpg',
      isAvailable: true,
      createdAt: now,
    },

    // Wraps & Sandwiches
    {
      id: 'item_wr_shawarma',
      categoryId: 'cat_wraps',
      name: 'Zinger Cheese Shawarma',
      description: 'Warm flatbread rolled with crunchy zinger strips, melted cheese, pickled veggies, and toum.',
      price: 350,
      size: 'Regular',
      imageUrl: '/menu-images/wrap_roll.jpg',
      isAvailable: true,
      createdAt: now,
    },
    {
      id: 'item_wr_club',
      categoryId: 'cat_wraps',
      name: 'Toasted Club Sandwich',
      description: 'Triple-decker toasted bread layered with spiced chicken, egg, cheddar, tomato, and house mayo.',
      price: 400,
      size: '4 Pcs',
      imageUrl: '/menu-images/wrap_roll.jpg',
      isAvailable: true,
      createdAt: now,
    },
    {
      id: 'item_wr_chapotla',
      categoryId: 'cat_wraps',
      name: 'Chapotla Grilled Wrap',
      description: 'Charred tortilla packed with smoky chipotle chicken, crisp slaw, olives, and jalapeno cheese.',
      price: 600,
      size: 'Large',
      imageUrl: '/menu-images/wrap_roll.jpg',
      isAvailable: true,
      createdAt: now,
    },
    {
      id: 'item_wr_malai_sw',
      categoryId: 'cat_wraps',
      name: 'Malai Boti Sandwich',
      description: 'Grilled flatbread sandwich stuffed with tender malai boti, green chutney, and bubbling cheese.',
      price: 650,
      size: 'Regular',
      imageUrl: '/menu-images/wrap_roll.jpg',
      isAvailable: true,
      createdAt: now,
    },

    // Wings & Fries
    {
      id: 'item_sd_wings_6',
      categoryId: 'cat_sides',
      name: 'Hot Chili Glazed Wings',
      description: 'Crispy fried wings tossed in glossy sweet-heat chili glaze, served with cool garlic dip.',
      price: 430,
      size: '5 Pcs',
      imageUrl: '/menu-images/wings_fries.jpg',
      isAvailable: true,
      createdAt: now,
    },
    {
      id: 'item_sd_wings_12',
      categoryId: 'cat_sides',
      name: 'Oven Baked BBQ Wings',
      description: 'Slow-baked juicy wings brushed with smoky honey BBQ reduction, garnished with herbs.',
      price: 750,
      size: '12 Pcs',
      imageUrl: '/menu-images/wings_fries.jpg',
      isAvailable: true,
      createdAt: now,
    },
    {
      id: 'item_sd_loaded_fries',
      categoryId: 'cat_sides',
      name: 'Loaded Cheese Fries',
      description: 'Crisp golden fries smothered in melted cheddar, smoky chicken chunks, jalapenos, and ranch.',
      price: 500,
      size: 'Shareable',
      imageUrl: '/menu-images/wings_fries.jpg',
      isAvailable: true,
      createdAt: now,
    },
    {
      id: 'item_sd_hotshots',
      categoryId: 'cat_sides',
      name: 'Crispy Hot Shots',
      description: 'Bite-sized seasoned chicken poppers fried extra crisp, served with smoky dip.',
      price: 550,
      size: '10 Pcs',
      imageUrl: '/menu-images/wings_fries.jpg',
      isAvailable: true,
      createdAt: now,
    },

    // Drinks & Desserts
    {
      id: 'item_dr_mint',
      categoryId: 'cat_drinks',
      name: 'Mint Citrus Cooler',
      description: 'Sparkling crushed mint lemonade over pebble ice with fresh lime zest and sea salt.',
      price: 220,
      size: 'Glass',
      imageUrl: '/menu-images/drinks_dessert.jpg',
      isAvailable: true,
      createdAt: now,
    },
    {
      id: 'item_dr_soda',
      categoryId: 'cat_drinks',
      name: 'Chilled Soft Drink',
      description: 'Ice-cold fountain cola, lemon-lime, or orange soda served with ice.',
      price: 180,
      size: '500 ml',
      imageUrl: '/menu-images/drinks_dessert.jpg',
      isAvailable: true,
      createdAt: now,
    },
    {
      id: 'item_ds_lava',
      categoryId: 'cat_drinks',
      name: 'Molten Lava Cake',
      description: 'Warm dark chocolate cake with a silky flowing ganache center and whipped cream.',
      price: 450,
      size: 'Single',
      imageUrl: '/menu-images/drinks_dessert.jpg',
      isAvailable: true,
      createdAt: now,
    },

    // Deals
    {
      id: 'item_dl_1',
      categoryId: 'cat_deals',
      name: 'Deal 1 — Solo Feast',
      description: '1 Small Pizza, 1 Chicken Shawarma, 1 Regular Fries & 500ml Chilled Drink.',
      price: 999,
      size: 'Combo',
      imageUrl: '/menu-images/pizza.jpg',
      isAvailable: true,
      createdAt: now,
    },
    {
      id: 'item_dl_2',
      categoryId: 'cat_deals',
      name: 'Deal 4 — Duo Box',
      description: '1 Medium Pizza, 1 Chapli Shawarma, 1 Crispy Fries & 1 Ltr Drink.',
      price: 1400,
      size: 'Combo',
      imageUrl: '/menu-images/burger.jpg',
      isAvailable: true,
      createdAt: now,
    },
    {
      id: 'item_dl_3',
      categoryId: 'cat_deals',
      name: 'Family Deal',
      description: '1 Large Pizza, 2 Zinger Burgers, 1 Mayo Fries & 1.5 Ltr Drink.',
      price: 2499,
      size: '4–5 Persons',
      imageUrl: '/menu-images/wings_fries.jpg',
      isAvailable: true,
      createdAt: now,
    },
  ];

  return { categories, items };
}

function createInitialDb(): DatabaseSchema {
  const { categories, items } = seedMenuData();
  const initialPassword = process.env.ADMIN_INITIAL_PASSWORD || 'admin1234';
  const { salt, hash } = hashPassword(initialPassword);
  const now = new Date().toISOString();
  return {
    version: 1,
    nextOrderSeq: 1001,
    customers: [],
    dailySpins: [],
    menuCategories: categories,
    menuItems: items,
    orders: [],
    settings: {
      restaurantName: "SM Food's",
      currencySymbol: 'Rs.',
      timezone: 'Asia/Karachi',
      otpEnabled: false,
      totalTables: 12,
      gameWeights: [...DEFAULT_GAME_WEIGHTS],
      updatedAt: now,
    },
    adminAuth: {
      passwordSalt: salt,
      passwordHash: hash,
      isDefaultPassword: !process.env.ADMIN_INITIAL_PASSWORD,
      updatedAt: now,
    },
  };
}

class RestaurantStore {
  private db: DatabaseSchema;

  constructor() {
    this.db = this.load();
  }

  private load(): DatabaseSchema {
    try {
      if (fs.existsSync(DB_FILE)) {
        const raw = fs.readFileSync(DB_FILE, 'utf8');
        const parsed = JSON.parse(raw) as Partial<DatabaseSchema>;
        if (parsed && parsed.settings && Array.isArray(parsed.menuCategories) && Array.isArray(parsed.menuItems) && parsed.adminAuth) {
          return {
            version: parsed.version || 1,
            nextOrderSeq: typeof parsed.nextOrderSeq === 'number' ? parsed.nextOrderSeq : 1001,
            customers: Array.isArray(parsed.customers) ? parsed.customers : [],
            dailySpins: Array.isArray(parsed.dailySpins) ? parsed.dailySpins : [],
            menuCategories: parsed.menuCategories,
            menuItems: parsed.menuItems,
            orders: Array.isArray(parsed.orders) ? parsed.orders : [],
            settings: {
              restaurantName: parsed.settings.restaurantName || "SM Food's",
              currencySymbol: parsed.settings.currencySymbol || 'Rs.',
              timezone: parsed.settings.timezone || 'Asia/Karachi',
              otpEnabled: Boolean(parsed.settings.otpEnabled),
              totalTables: Math.max(1, Math.min(100, Number(parsed.settings.totalTables) || 12)),
              gameWeights:
                Array.isArray(parsed.settings.gameWeights) && parsed.settings.gameWeights.length === PLINKO_SLOTS.length
                  ? parsed.settings.gameWeights.map((w) => Math.max(0, Number(w) || 0))
                  : [...DEFAULT_GAME_WEIGHTS],
              updatedAt: parsed.settings.updatedAt || new Date().toISOString(),
            },
            adminAuth: parsed.adminAuth,
          };
        }
      }
    } catch (err) {
      console.error('Failed to load DB file, initializing fresh store:', err);
    }
    const fresh = createInitialDb();
    this.save(fresh);
    return fresh;
  }

  private save(target: DatabaseSchema = this.db): void {
    try {
      if (!fs.existsSync(DATA_DIR)) {
        fs.mkdirSync(DATA_DIR, { recursive: true });
      }
      const tmp = `${DB_FILE}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify(target, null, 2), 'utf8');
      fs.renameSync(tmp, DB_FILE);
    } catch (err) {
      console.error('Failed to persist DB file:', err);
    }
  }

  getSettings(): RestaurantSettings {
    return { ...this.db.settings, gameWeights: [...this.db.settings.gameWeights] };
  }

  getPublicConfig() {
    const s = this.db.settings;
    return {
      restaurantName: s.restaurantName,
      currencySymbol: s.currencySymbol,
      timezone: s.timezone,
      otpEnabled: s.otpEnabled,
      totalTables: s.totalTables,
      todayDate: getRestaurantDate(s.timezone),
      slots: [...PLINKO_SLOTS],
    };
  }

  updateSettings(patch: Partial<RestaurantSettings>): RestaurantSettings {
    const s = this.db.settings;
    if (typeof patch.restaurantName === 'string') {
      const name = patch.restaurantName.trim().slice(0, 60);
      if (name) s.restaurantName = name;
    }
    if (typeof patch.currencySymbol === 'string') {
      const sym = patch.currencySymbol.trim().slice(0, 8);
      if (sym) s.currencySymbol = sym;
    }
    if (typeof patch.timezone === 'string') {
      const tz = patch.timezone.trim();
      try {
        new Intl.DateTimeFormat('en-CA', { timeZone: tz }).format(new Date());
        s.timezone = tz;
      } catch {
        // Keep existing timezone if invalid
      }
    }
    if (typeof patch.otpEnabled === 'boolean') {
      s.otpEnabled = patch.otpEnabled;
    }
    if (typeof patch.totalTables === 'number' && Number.isFinite(patch.totalTables)) {
      s.totalTables = Math.max(1, Math.min(100, Math.round(patch.totalTables)));
    }
    if (Array.isArray(patch.gameWeights) && patch.gameWeights.length === PLINKO_SLOTS.length) {
      const cleaned = patch.gameWeights.map((w) => Math.max(0, Math.min(1000, Number(w) || 0)));
      const sum = cleaned.reduce((a, b) => a + b, 0);
      if (sum > 0) {
        s.gameWeights = cleaned;
      }
    }
    s.updatedAt = new Date().toISOString();
    this.save();
    return this.getSettings();
  }

  getAdminAuthState(): { isDefaultPassword: boolean; updatedAt: string } {
    return {
      isDefaultPassword: this.db.adminAuth.isDefaultPassword,
      updatedAt: this.db.adminAuth.updatedAt,
    };
  }

  checkAdminPassword(password: string): boolean {
    return verifyPassword(password, this.db.adminAuth);
  }

  changeAdminPassword(newPassword: string): void {
    const { salt, hash } = hashPassword(newPassword);
    this.db.adminAuth = {
      passwordSalt: salt,
      passwordHash: hash,
      isDefaultPassword: false,
      updatedAt: new Date().toISOString(),
    };
    this.save();
  }

  // ── Menu ─────────────────────────────────────────────────────
  getMenu(includeUnavailable = false): { categories: MenuCategory[]; items: MenuItem[] } {
    const categories = [...this.db.menuCategories].sort((a, b) => a.sortOrder - b.sortOrder);
    const items = includeUnavailable
      ? [...this.db.menuItems]
      : this.db.menuItems.filter((item) => item.isAvailable);
    return { categories, items };
  }

  addCategory(name: string, sortOrder?: number): MenuCategory {
    const cleanName = name.trim().slice(0, 50);
    const maxSort = this.db.menuCategories.reduce((m, c) => Math.max(m, c.sortOrder), 0);
    const cat: MenuCategory = {
      id: makeId('cat'),
      name: cleanName,
      sortOrder: typeof sortOrder === 'number' && Number.isFinite(sortOrder) ? sortOrder : maxSort + 1,
      createdAt: new Date().toISOString(),
    };
    this.db.menuCategories.push(cat);
    this.save();
    return cat;
  }

  updateCategory(id: string, patch: { name?: string; sortOrder?: number }): MenuCategory | null {
    const cat = this.db.menuCategories.find((c) => c.id === id);
    if (!cat) return null;
    if (typeof patch.name === 'string' && patch.name.trim()) {
      cat.name = patch.name.trim().slice(0, 50);
    }
    if (typeof patch.sortOrder === 'number' && Number.isFinite(patch.sortOrder)) {
      cat.sortOrder = Math.round(patch.sortOrder);
    }
    this.save();
    return cat;
  }

  deleteCategory(id: string): { ok: boolean; reason?: string } {
    const idx = this.db.menuCategories.findIndex((c) => c.id === id);
    if (idx === -1) return { ok: false, reason: 'Category not found' };
    const hasItems = this.db.menuItems.some((item) => item.categoryId === id);
    if (hasItems) return { ok: false, reason: 'Remove or reassign items in this category first.' };
    this.db.menuCategories.splice(idx, 1);
    this.save();
    return { ok: true };
  }

  addItem(input: {
    categoryId: string;
    name: string;
    description?: string;
    price: number;
    size?: string;
    imageUrl?: string;
    isAvailable?: boolean;
  }): MenuItem | null {
    if (!this.db.menuCategories.some((c) => c.id === input.categoryId)) return null;
    const item: MenuItem = {
      id: makeId('item'),
      categoryId: input.categoryId,
      name: input.name.trim().slice(0, 80),
      description: String(input.description || '').trim().slice(0, 240),
      price: Math.max(1, Math.round(Number(input.price) || 0)),
      size: String(input.size || '').trim().slice(0, 30),
      imageUrl: sanitizeImageUrl(input.imageUrl),
      isAvailable: input.isAvailable !== false,
      createdAt: new Date().toISOString(),
    };
    this.db.menuItems.push(item);
    this.save();
    return item;
  }

  updateItem(
    id: string,
    patch: Partial<Pick<MenuItem, 'categoryId' | 'name' | 'description' | 'price' | 'size' | 'imageUrl' | 'isAvailable'>>,
  ): MenuItem | null {
    const item = this.db.menuItems.find((i) => i.id === id);
    if (!item) return null;
    if (patch.categoryId && this.db.menuCategories.some((c) => c.id === patch.categoryId)) {
      item.categoryId = patch.categoryId;
    }
    if (typeof patch.name === 'string' && patch.name.trim()) {
      item.name = patch.name.trim().slice(0, 80);
    }
    if (typeof patch.description === 'string') {
      item.description = patch.description.trim().slice(0, 240);
    }
    if (typeof patch.price === 'number' && Number.isFinite(patch.price) && patch.price > 0) {
      item.price = Math.round(patch.price);
    }
    if (typeof patch.size === 'string') {
      item.size = patch.size.trim().slice(0, 30);
    }
    if (typeof patch.imageUrl === 'string') {
      item.imageUrl = sanitizeImageUrl(patch.imageUrl);
    }
    if (typeof patch.isAvailable === 'boolean') {
      item.isAvailable = patch.isAvailable;
    }
    this.save();
    return item;
  }

  deleteItem(id: string): boolean {
    const idx = this.db.menuItems.findIndex((i) => i.id === id);
    if (idx === -1) return false;
    this.db.menuItems.splice(idx, 1);
    this.save();
    return true;
  }

  // ── Customers & Daily Spins ──────────────────────────────────
  upsertCustomer(phone: string, name: string): CustomerRecord {
    let customer = this.db.customers.find((c) => c.phone === phone);
    const cleanName = String(name || '').trim().slice(0, 60);
    if (customer) {
      if (cleanName) customer.name = cleanName;
      this.save();
      return customer;
    }
    customer = {
      id: makeId('cust'),
      phone,
      name: cleanName,
      createdAt: new Date().toISOString(),
    };
    this.db.customers.push(customer);
    this.save();
    return customer;
  }

  checkSpinStatus(phone: string, deviceId: string) {
    const todayDate = getRestaurantDate(this.db.settings.timezone);
    const customer = this.db.customers.find((c) => c.phone === phone);
    const phoneSpin = this.db.dailySpins.find((s) => s.phone === phone && s.spinDate === todayDate);
    const deviceSpin =
      deviceId && !phoneSpin
        ? this.db.dailySpins.find((s) => s.deviceId === deviceId && s.spinDate === todayDate)
        : undefined;

    const chosen = phoneSpin || null;
    return {
      todayDate,
      phone,
      hasPlayedToday: Boolean(phoneSpin),
      blockedByDevice: Boolean(deviceSpin),
      customerName: customer?.name || phoneSpin?.customerName || '',
      spin: chosen
        ? {
            slotIndex: chosen.slotIndex,
            discountPercent: chosen.discountPercent,
            claimCode: chosen.claimCode,
            dropSeed: chosen.dropSeed,
            isRedeemed: chosen.isRedeemed,
            redeemedOrderId: chosen.redeemedOrderId,
            spinDate: chosen.spinDate,
            createdAt: chosen.createdAt,
          }
        : null,
    };
  }

  playDailySpin(input: { phone: string; name: string; deviceId: string; ipAddress: string }): {
    ok: boolean;
    alreadyPlayed?: boolean;
    blockedByDevice?: boolean;
    error?: string;
    spin?: DailySpinRecord;
  } {
    const todayDate = getRestaurantDate(this.db.settings.timezone);
    const existingPhoneSpin = this.db.dailySpins.find(
      (s) => s.phone === input.phone && s.spinDate === todayDate,
    );
    if (existingPhoneSpin) {
      return { ok: false, alreadyPlayed: true, spin: existingPhoneSpin };
    }

    if (input.deviceId) {
      const existingDeviceSpin = this.db.dailySpins.find(
        (s) => s.deviceId === input.deviceId && s.spinDate === todayDate,
      );
      if (existingDeviceSpin) {
        return {
          ok: false,
          blockedByDevice: true,
          error: 'This device has already used its daily ball drop today.',
        };
      }
    }

    this.upsertCustomer(input.phone, input.name);

    const weights = this.db.settings.gameWeights;
    const totalWeight = weights.reduce((acc, w) => acc + Math.max(0, w), 0);
    let slotIndex = 5; // safe fallback 3%
    if (totalWeight > 0) {
      let roll = (crypto.randomBytes(4).readUInt32BE(0) / 0x100000000) * totalWeight;
      for (let i = 0; i < weights.length; i++) {
        roll -= Math.max(0, weights[i]);
        if (roll < 0) {
          slotIndex = i;
          break;
        }
      }
    }

    const discountPercent = PLINKO_SLOTS[slotIndex];
    const existingCodes = new Set(this.db.dailySpins.map((s) => s.claimCode));
    const claimCode = generateClaimCode(existingCodes);
    const dropSeed = crypto.randomInt(1, 2147483647);

    const record: DailySpinRecord = {
      id: makeId('spin'),
      phone: input.phone,
      customerName: String(input.name || '').trim().slice(0, 60),
      spinDate: todayDate,
      slotIndex,
      discountPercent,
      claimCode,
      dropSeed,
      isRedeemed: false,
      redeemedOrderId: null,
      deviceId: String(input.deviceId || '').slice(0, 100),
      ipAddress: String(input.ipAddress || '').slice(0, 64),
      createdAt: new Date().toISOString(),
    };

    this.db.dailySpins.push(record);
    this.save();
    return { ok: true, spin: record };
  }

  getSpins(dateFilter?: string): DailySpinRecord[] {
    const targetDate = dateFilter && /^\d{4}-\d{2}-\d{2}$/.test(dateFilter)
      ? dateFilter
      : dateFilter === 'all'
        ? ''
        : getRestaurantDate(this.db.settings.timezone);
    const list = targetDate
      ? this.db.dailySpins.filter((s) => s.spinDate === targetDate)
      : [...this.db.dailySpins];
    return list.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  resetSpinsForTest(phone?: string): { removed: number } {
    const todayDate = getRestaurantDate(this.db.settings.timezone);
    const before = this.db.dailySpins.length;
    if (phone) {
      const normalized = normalizePhone(phone);
      this.db.dailySpins = this.db.dailySpins.filter(
        (s) => !(s.phone === normalized && s.spinDate === todayDate),
      );
    } else {
      this.db.dailySpins = this.db.dailySpins.filter((s) => s.spinDate !== todayDate);
    }
    const removed = before - this.db.dailySpins.length;
    if (removed > 0) this.save();
    return { removed };
  }

  // ── Orders ───────────────────────────────────────────────────
  placeOrder(input: {
    tableNumber: number;
    phone: string;
    customerName: string;
    claimCode?: string;
    notes?: string;
    items: Array<{ menuItemId: string; quantity: number }>;
  }): { ok: boolean; error?: string; order?: OrderRecord } {
    if (!Array.isArray(input.items) || input.items.length === 0) {
      return { ok: false, error: 'Your cart is empty.' };
    }
    const tableNum = Math.round(Number(input.tableNumber));
    if (!Number.isFinite(tableNum) || tableNum < 1 || tableNum > 200) {
      return { ok: false, error: 'Please select a valid table number.' };
    }

    // Aggregate duplicate item IDs and re-price strictly from server DB
    const qtyByItem = new Map<string, number>();
    for (const rawItem of input.items) {
      const id = String(rawItem?.menuItemId || '');
      const qty = Math.floor(Number(rawItem?.quantity));
      if (!id || !Number.isFinite(qty) || qty < 1 || qty > 50) continue;
      qtyByItem.set(id, Math.min(50, (qtyByItem.get(id) || 0) + qty));
    }
    if (qtyByItem.size === 0) {
      return { ok: false, error: 'No valid menu items in cart.' };
    }

    const orderId = makeId('ord');
    const resolvedItems: OrderItemRecord[] = [];
    let subtotal = 0;

    for (const [menuItemId, quantity] of qtyByItem.entries()) {
      const menuItem = this.db.menuItems.find((i) => i.id === menuItemId);
      if (!menuItem || !menuItem.isAvailable) {
        return { ok: false, error: 'One or more items in your cart are currently unavailable.' };
      }
      subtotal += menuItem.price * quantity;
      resolvedItems.push({
        id: makeId('oi'),
        orderId,
        menuItemId: menuItem.id,
        itemName: menuItem.name,
        size: menuItem.size,
        quantity,
        unitPrice: menuItem.price,
      });
    }

    // Verify daily claim code atomically
    let appliedSpin: DailySpinRecord | null = null;
    const todayDate = getRestaurantDate(this.db.settings.timezone);
    const providedCode = String(input.claimCode || '').trim().toUpperCase();
    if (providedCode) {
      const spin = this.db.dailySpins.find(
        (s) =>
          s.claimCode.toUpperCase() === providedCode &&
          s.phone === input.phone &&
          s.spinDate === todayDate,
      );
      if (!spin) {
        return { ok: false, error: 'Claim code is invalid or expired for today.' };
      }
      if (spin.isRedeemed) {
        return { ok: false, error: 'This daily discount has already been used today.' };
      }
      appliedSpin = spin;
    }

    const discountPercent = appliedSpin ? appliedSpin.discountPercent : 0;
    const discountAmount = Math.round((subtotal * discountPercent) / 100);
    const total = Math.max(0, subtotal - discountAmount);
    const now = new Date().toISOString();
    const orderCode = `ORD-${this.db.nextOrderSeq++}`;

    this.upsertCustomer(input.phone, input.customerName);

    const order: OrderRecord = {
      id: orderId,
      orderCode,
      tableNumber: tableNum,
      phone: input.phone,
      customerName: String(input.customerName || '').trim().slice(0, 60),
      claimCode: appliedSpin ? appliedSpin.claimCode : null,
      subtotal,
      discountPercent,
      discountAmount,
      total,
      status: 'New',
      notes: String(input.notes || '').trim().slice(0, 240),
      items: resolvedItems,
      createdAt: now,
      updatedAt: now,
    };

    if (appliedSpin) {
      appliedSpin.isRedeemed = true;
      appliedSpin.redeemedOrderId = order.id;
    }

    this.db.orders.unshift(order);
    // Keep most recent 500 orders to prevent unbounded file growth
    if (this.db.orders.length > 500) {
      this.db.orders = this.db.orders.slice(0, 500);
    }
    this.save();
    return { ok: true, order };
  }

  getOrders(): OrderRecord[] {
    return [...this.db.orders].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  updateOrderStatus(id: string, status: OrderStatus): OrderRecord | null {
    const order = this.db.orders.find((o) => o.id === id);
    if (!order) return null;
    order.status = status;
    order.updatedAt = new Date().toISOString();
    this.save();
    return order;
  }
}

function sanitizeImageUrl(raw?: string): string {
  const s = String(raw || '').trim();
  if (!s) return '/menu-images/pizza.jpg';
  if (s.startsWith('/menu-images/') || s.startsWith('/')) {
    return s.slice(0, 250);
  }
  try {
    const parsed = new URL(s);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.toString().slice(0, 500);
    }
  } catch {
    // ignore invalid URL
  }
  return '/menu-images/pizza.jpg';
}

export const store = new RestaurantStore();
