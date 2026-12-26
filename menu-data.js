/**
 * SM FOOD'S POS — OFFICIAL MENU & DEALS DATA
 * Updated with latest items, sizes, categories, and special deals.
 */
(function(window){
  'use strict';

  const DEFAULT_MENU_DATA = {
    "menu": [
      {
        "category": "Pizza - Regular Flavor",
        "items": [
          { "name": "Tikka", "price": 499, "size": "Small", "type": "Regular" },
          { "name": "Tikka", "price": 950, "size": "Medium", "type": "Regular" },
          { "name": "Tikka", "price": 1350, "size": "Large", "type": "Regular" },
          { "name": "Tikka", "price": 2000, "size": "XL", "type": "Regular" },
          { "name": "Fajita", "price": 499, "size": "Small", "type": "Regular" },
          { "name": "Fajita", "price": 950, "size": "Medium", "type": "Regular" },
          { "name": "Fajita", "price": 1350, "size": "Large", "type": "Regular" },
          { "name": "Fajita", "price": 2000, "size": "XL", "type": "Regular" },
          { "name": "Supreme", "price": 499, "size": "Small", "type": "Regular" },
          { "name": "Supreme", "price": 950, "size": "Medium", "type": "Regular" },
          { "name": "Supreme", "price": 1350, "size": "Large", "type": "Regular" },
          { "name": "Supreme", "price": 2000, "size": "XL", "type": "Regular" },
          { "name": "Hot & Spicy", "price": 499, "size": "Small", "type": "Regular" },
          { "name": "Hot & Spicy", "price": 950, "size": "Medium", "type": "Regular" },
          { "name": "Hot & Spicy", "price": 1350, "size": "Large", "type": "Regular" },
          { "name": "Hot & Spicy", "price": 2000, "size": "XL", "type": "Regular" },
          { "name": "B.B.Q", "price": 499, "size": "Small", "type": "Regular" },
          { "name": "B.B.Q", "price": 950, "size": "Medium", "type": "Regular" },
          { "name": "B.B.Q", "price": 1350, "size": "Large", "type": "Regular" },
          { "name": "B.B.Q", "price": 2000, "size": "XL", "type": "Regular" },
          { "name": "Bone Fire", "price": 499, "size": "Small", "type": "Regular" },
          { "name": "Bone Fire", "price": 950, "size": "Medium", "type": "Regular" },
          { "name": "Bone Fire", "price": 1350, "size": "Large", "type": "Regular" },
          { "name": "Bone Fire", "price": 2000, "size": "XL", "type": "Regular" }
        ]
      },
      {
        "category": "Pizza - Special Flavor",
        "items": [
          { "name": "Malai Boti", "price": 600, "size": "Small", "type": "Special" },
          { "name": "Malai Boti", "price": 1100, "size": "Medium", "type": "Special" },
          { "name": "Malai Boti", "price": 1550, "size": "Large", "type": "Special" },
          { "name": "Malai Boti", "price": 2250, "size": "XL", "type": "Special" },
          { "name": "Behari Kabab", "price": 600, "size": "Small", "type": "Special" },
          { "name": "Behari Kabab", "price": 1100, "size": "Medium", "type": "Special" },
          { "name": "Behari Kabab", "price": 1550, "size": "Large", "type": "Special" },
          { "name": "Behari Kabab", "price": 2250, "size": "XL", "type": "Special" },
          { "name": "Kabab Stuffer", "price": 600, "size": "Small", "type": "Special" },
          { "name": "Kabab Stuffer", "price": 1100, "size": "Medium", "type": "Special" },
          { "name": "Kabab Stuffer", "price": 1550, "size": "Large", "type": "Special" },
          { "name": "Kabab Stuffer", "price": 2250, "size": "XL", "type": "Special" },
          { "name": "Mughlai", "price": 600, "size": "Small", "type": "Special" },
          { "name": "Mughlai", "price": 1100, "size": "Medium", "type": "Special" },
          { "name": "Mughlai", "price": 1550, "size": "Large", "type": "Special" },
          { "name": "Mughlai", "price": 2250, "size": "XL", "type": "Special" },
          { "name": "2in1 Pizza", "price": 600, "size": "Small", "type": "Special" },
          { "name": "2in1 Pizza", "price": 1100, "size": "Medium", "type": "Special" },
          { "name": "2in1 Pizza", "price": 1550, "size": "Large", "type": "Special" },
          { "name": "2in1 Pizza", "price": 2250, "size": "XL", "type": "Special" },
          { "name": "Chicken Cheese Stuffer", "price": 600, "size": "Small", "type": "Special" },
          { "name": "Chicken Cheese Stuffer", "price": 1100, "size": "Medium", "type": "Special" },
          { "name": "Chicken Cheese Stuffer", "price": 1550, "size": "Large", "type": "Special" },
          { "name": "Chicken Cheese Stuffer", "price": 2250, "size": "XL", "type": "Special" },
          { "name": "Cocktail Pizza", "price": 600, "size": "Small", "type": "Special" },
          { "name": "Cocktail Pizza", "price": 1100, "size": "Medium", "type": "Special" },
          { "name": "Cocktail Pizza", "price": 1550, "size": "Large", "type": "Special" },
          { "name": "Cocktail Pizza", "price": 2250, "size": "XL", "type": "Special" },
          { "name": "Creamy Tikka", "price": 600, "size": "Small", "type": "Special" },
          { "name": "Creamy Tikka", "price": 1100, "size": "Medium", "type": "Special" },
          { "name": "Creamy Tikka", "price": 1550, "size": "Large", "type": "Special" },
          { "name": "Creamy Tikka", "price": 2250, "size": "XL", "type": "Special" }
        ]
      },
      {
        "category": "Pizza - SM Special Flavor",
        "items": [
          { "name": "Crown Crust", "price": 1200, "size": "Medium", "type": "SM Special" },
          { "name": "Crown Crust", "price": 1600, "size": "Large", "type": "SM Special" },
          { "name": "Crown Crust", "price": 2300, "size": "XL", "type": "SM Special" },
          { "name": "Lazania", "price": 1200, "size": "Medium", "type": "SM Special" },
          { "name": "Lazania", "price": 1600, "size": "Large", "type": "SM Special" },
          { "name": "Lazania", "price": 2300, "size": "XL", "type": "SM Special" },
          { "name": "Jamaican", "price": 1200, "size": "Medium", "type": "SM Special" },
          { "name": "Jamaican", "price": 1600, "size": "Large", "type": "SM Special" },
          { "name": "Jamaican", "price": 2300, "size": "XL", "type": "SM Special" },
          { "name": "Kababish", "price": 1200, "size": "Medium", "type": "SM Special" },
          { "name": "Kababish", "price": 1600, "size": "Large", "type": "SM Special" },
          { "name": "Kababish", "price": 2300, "size": "XL", "type": "SM Special" }
        ]
      },
      {
        "category": "Burger",
        "items": [
          { "name": "Patty Burger", "price": 350, "size": "", "type": "Regular" },
          { "name": "Zinger Burger", "price": 400, "size": "", "type": "Regular" },
          { "name": "Chapli Burger", "price": 400, "size": "", "type": "Regular" },
          { "name": "Double Patty Burger", "price": 450, "size": "", "type": "Regular" },
          { "name": "Wrap Cheesy Burger", "price": 450, "size": "", "type": "Regular" },
          { "name": "Tower Burger", "price": 500, "size": "", "type": "Regular" },
          { "name": "Double Decker Burger", "price": 550, "size": "", "type": "Regular" },
          { "name": "Mughlai Double Decker", "price": 600, "size": "", "type": "Regular" }
        ]
      },
      {
        "category": "Sandwich",
        "items": [
          { "name": "Club Sandwich", "price": 400, "size": "", "type": "Regular" },
          { "name": "Cheese Sandwich", "price": 450, "size": "", "type": "Regular" },
          { "name": "Crunch Sandwich", "price": 500, "size": "", "type": "Regular" },
          { "name": "Malai Boti Sandwich", "price": 650, "size": "", "type": "Regular" },
          { "name": "Pizza Sandwich", "price": 600, "size": "", "type": "Regular" }
        ]
      },
      {
        "category": "Shawarma",
        "items": [
          { "name": "Chicken Shawarma", "price": 200, "size": "", "type": "Regular" },
          { "name": "Special Sauce Shawarma", "price": 250, "size": "", "type": "Regular" },
          { "name": "Kabab Shawarma", "price": 250, "size": "", "type": "Regular" },
          { "name": "Chapli Shawarma", "price": 250, "size": "", "type": "Regular" },
          { "name": "Zinger Shawarma", "price": 300, "size": "", "type": "Regular" },
          { "name": "Chicken Cheese Shawarma", "price": 300, "size": "", "type": "Regular" },
          { "name": "Zinger Cheese Shawarma", "price": 350, "size": "", "type": "Regular" }
        ]
      },
      {
        "category": "Pasta",
        "items": [
          { "name": "Oven Baked Pasta", "price": 450, "size": "Medium", "type": "Regular" },
          { "name": "Oven Baked Pasta", "price": 650, "size": "Large", "type": "Regular" },
          { "name": "Crunchy Pasta", "price": 500, "size": "Medium", "type": "Regular" },
          { "name": "Crunchy Pasta", "price": 700, "size": "Large", "type": "Regular" },
          { "name": "Mashroom Olive's Pasta", "price": 550, "size": "Medium", "type": "Regular" },
          { "name": "Mashroom Olive's Pasta", "price": 750, "size": "Large", "type": "Regular" }
        ]
      },
      {
        "category": "Fries",
        "items": [
          { "name": "Cheesy Fries", "price": 550, "size": "", "type": "Regular" },
          { "name": "Loaded Fries", "price": 500, "size": "", "type": "Regular" },
          { "name": "Mayo Fries", "price": 350, "size": "", "type": "Regular" },
          { "name": "Plain Fries", "price": 250, "size": "", "type": "Regular" }
        ]
      },
      {
        "category": "Paratha",
        "items": [
          { "name": "Chicken Paratha", "price": 350, "size": "", "type": "Regular" },
          { "name": "Zinger Paratha", "price": 400, "size": "", "type": "Regular" },
          { "name": "Kabab Paratha", "price": 400, "size": "", "type": "Regular" },
          { "name": "Malai Boti Paratha", "price": 420, "size": "", "type": "Regular" },
          { "name": "Chapli Paratha", "price": 450, "size": "", "type": "Regular" }
        ]
      },
      {
        "category": "Appitizer",
        "items": [
          { "name": "Hot Wings", "price": 400, "size": "6pcs", "type": "Regular" },
          { "name": "Hot Wings", "price": 700, "size": "12pcs", "type": "Regular" },
          { "name": "Oven Baked Wings", "price": 450, "size": "6pcs", "type": "Regular" },
          { "name": "Oven Baked Wings", "price": 750, "size": "12pcs", "type": "Regular" },
          { "name": "Mughlai Wings", "price": 450, "size": "5pcs", "type": "Regular" },
          { "name": "Mughlai Wings", "price": 750, "size": "10pcs", "type": "Regular" },
          { "name": "Hot Chili Wings", "price": 430, "size": "5pcs", "type": "Regular" },
          { "name": "Hot Chili Wings", "price": 650, "size": "10pcs", "type": "Regular" },
          { "name": "Hot Shots", "price": 300, "size": "5pcs", "type": "Regular" },
          { "name": "Hot Shots", "price": 550, "size": "10pcs", "type": "Regular" },
          { "name": "Nuggets", "price": 300, "size": "6pcs", "type": "Regular" },
          { "name": "Nuggets", "price": 600, "size": "12pcs", "type": "Regular" }
        ]
      },
      {
        "category": "Fried Chicken",
        "items": [
          { "name": "Fried Chicken", "price": 250, "size": "1 Pcs", "type": "Regular" },
          { "name": "Fried Chicken", "price": 650, "size": "3 Pcs", "type": "Regular" }
        ]
      },
      {
        "category": "Roll",
        "items": [
          { "name": "Kabab Roll", "price": 550, "size": "", "type": "Regular" },
          { "name": "Spin Roll", "price": 650, "size": "", "type": "Regular" },
          { "name": "Queen Roll", "price": 700, "size": "", "type": "Regular" }
        ]
      },
      {
        "category": "Platter",
        "items": [
          { "name": "Platter-2 Shawarma Platter", "price": 450, "size": "", "type": "Regular" },
          { "name": "Platter-2 Kabab Roll + 4 wings + Fries + Mayo Dip", "price": 850, "size": "", "type": "Regular" },
          { "name": "Platter-3 Spin Roll + 4 Oven Baked Wing + Dip + 300ml Drink", "price": 950, "size": "", "type": "Regular" }
        ]
      },
      {
        "category": "Wrap",
        "items": [
          { "name": "Zinger Wrap", "price": 550, "size": "", "type": "Regular" },
          { "name": "Chicken Wrap", "price": 500, "size": "", "type": "Regular" },
          { "name": "Chapotla Wrap", "price": 600, "size": "", "type": "Regular" },
          { "name": "Jalapeno Wrap", "price": 500, "size": "", "type": "Regular" },
          { "name": "Crunch Wrap", "price": 550, "size": "", "type": "Regular" }
        ]
      }
    ],
    "deals": [
      { "title": "Deal-1", "price": 999, "description": "1 Small Pizza, 1 Shawarma, 1 Fries, 500ml Drink" },
      { "title": "Deal-2", "price": 900, "description": "1 Special Small Pizza, 1 Kabab, 1 Shawarma, 300ml Drink" },
      { "title": "Deal-3", "price": 1250, "description": "3 Zinger Burger, 1 Ltr Drink" },
      { "title": "Deal-4", "price": 1400, "description": "1 Medium Pizza, 1 Chapli Shawarma, 1 Fries, 1 Ltr Drink" },
      { "title": "Deal-5", "price": 1700, "description": "1 Medium Pizza, 5 Wings, 1 Zinger Burger, 1 Ltr Drink" },
      { "title": "Deal-6", "price": 1950, "description": "3 Medium Pasta, 3 Pcs Fried Chicken, 1 Ltr Drink" },
      { "title": "Deal-7", "price": 2050, "description": "1 Large Pizza, 1 Medium Pasta, 5 Hot Shots, 1 Ltr Drink" },
      { "title": "Deal-8", "price": 2350, "description": "1 M Special Pizza, 1 Large Pasta, 1 Plain Fries, 5 Pcs Oven Backed Wing, 1.5 Ltr Drink" },
      { "title": "Deal-9", "price": 2450, "description": "1 Large Pizza, 2 Zinger Burger, 1 Special Sauce Shawarma, 500ml Drink" },
      { "title": "Deal-10", "price": 3050, "description": "1 Large Pizza, 1 Chapli Burger, 1 Crunch Wrap, 5 Hot Chili Wings, 1 Mayo Fries, 1.5 Ltr Drink" },
      { "title": "Deal-11", "price": 2950, "description": "1 XL Pizza, Platter 2, 1.5 Ltr Drink" },
      { "title": "Deal-12", "price": 3950, "description": "1 M Crown Crust, 1 Zinger Wrap, 3 Pcs Fried Chicken, 1 Spin Roll, 1 Large Pasta, 1 Zinger Burger, 1 Ltr +300 ml Drink" },
      { "title": "Student Deal-1", "price": 750, "description": "1 Small Pizza, 1 Fries, 1 300ml Drink" },
      { "title": "Student Deal-2", "price": 1050, "description": "1 Special S Pizza, 1 Medium Pasta, 300ml Drink" },
      { "title": "Student Deal-3", "price": 1650, "description": "4 Zinger Burger, 1 Ltr Drink" },
      { "title": "Student Deal-4", "price": 1450, "description": "1 Medium Pizza, 12 Hot Wings" },
      { "title": "Family Deal", "price": 2499, "description": "1 Large Pizza, 2 Zinger Burger, 1 Mayo Fries, 1.5 Ltr Drink" }
    ]
  };

  window.SM_DEFAULT_MENU_DATA = DEFAULT_MENU_DATA;

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = DEFAULT_MENU_DATA;
  }
})(typeof window !== 'undefined' ? window : globalThis);
