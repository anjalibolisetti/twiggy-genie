CREATE TABLE IF NOT EXISTS users (
  id INT AUTO_INCREMENT PRIMARY KEY,
  email VARCHAR(190) NOT NULL UNIQUE,
  password_hash VARCHAR(100) NOT NULL,
  name VARCHAR(100) NOT NULL,
  diet ENUM('veg','nonveg','jain','eggetarian') NOT NULL DEFAULT 'nonveg',
  default_budget INT NULL,
  city VARCHAR(50) NOT NULL,
  address_line VARCHAR(255) NULL,
  lat DECIMAL(9,6) NULL,
  lng DECIMAL(9,6) NULL,
  is_eval TINYINT(1) NOT NULL DEFAULT 0,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS user_allergens (
  user_id INT NOT NULL,
  allergen VARCHAR(30) NOT NULL,
  PRIMARY KEY (user_id, allergen),
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS auth_tokens (
  token_hash CHAR(64) PRIMARY KEY,
  user_id INT NOT NULL,
  expires_at DATETIME NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS restaurants (
  id VARCHAR(10) PRIMARY KEY,
  name VARCHAR(120) NOT NULL,
  city VARCHAR(50) NOT NULL,
  cuisine VARCHAR(50) NOT NULL,
  description TEXT,
  lat DECIMAL(9,6) NOT NULL,
  lng DECIMAL(9,6) NOT NULL,
  rating DECIMAL(2,1) NOT NULL,
  open_hours VARCHAR(20) NOT NULL,
  is_open TINYINT(1) NOT NULL,
  price_band TINYINT NOT NULL,
  INDEX idx_rest_city (city),
  INDEX idx_rest_cuisine (cuisine)
);

CREATE TABLE IF NOT EXISTS dishes (
  id VARCHAR(10) PRIMARY KEY,
  restaurant_id VARCHAR(10) NOT NULL,
  name VARCHAR(120) NOT NULL,
  veg_type ENUM('veg','egg','nonveg') NOT NULL,
  jain_friendly TINYINT(1) NOT NULL,
  spice_level TINYINT NOT NULL,
  price DECIMAL(8,2) NOT NULL,
  prep_minutes INT NOT NULL,
  rating DECIMAL(2,1) NOT NULL,
  FOREIGN KEY (restaurant_id) REFERENCES restaurants(id),
  INDEX idx_dish_rest (restaurant_id),
  INDEX idx_dish_price (price)
);

CREATE TABLE IF NOT EXISTS dish_allergens (
  dish_id VARCHAR(10) NOT NULL,
  allergen VARCHAR(30) NOT NULL,
  PRIMARY KEY (dish_id, allergen),
  FOREIGN KEY (dish_id) REFERENCES dishes(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS carts (
  user_id INT PRIMARY KEY,
  restaurant_id VARCHAR(10) NULL,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  FOREIGN KEY (restaurant_id) REFERENCES restaurants(id)
);

CREATE TABLE IF NOT EXISTS cart_items (
  user_id INT NOT NULL,
  dish_id VARCHAR(10) NOT NULL,
  quantity INT NOT NULL,
  PRIMARY KEY (user_id, dish_id),
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  FOREIGN KEY (dish_id) REFERENCES dishes(id)
);

CREATE TABLE IF NOT EXISTS confirmations (
  id VARCHAR(40) PRIMARY KEY,
  user_id INT NOT NULL,
  cart_hash CHAR(64) NOT NULL,
  total DECIMAL(10,2) NOT NULL,
  expires_at DATETIME NOT NULL,
  used_at DATETIME NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS orders (
  id INT AUTO_INCREMENT PRIMARY KEY,
  user_id INT NOT NULL,
  restaurant_id VARCHAR(10) NOT NULL,
  status ENUM('PLACED','ACCEPTED','PREPARING','OUT_FOR_DELIVERY','DELIVERED','CANCELLED') NOT NULL DEFAULT 'PLACED',
  total DECIMAL(10,2) NOT NULL,
  delivery_address VARCHAR(255) NOT NULL,
  eta_minutes INT NOT NULL,
  confirmation_id VARCHAR(40) NOT NULL UNIQUE,
  placed_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (user_id) REFERENCES users(id),
  FOREIGN KEY (restaurant_id) REFERENCES restaurants(id),
  INDEX idx_orders_user (user_id)
);

CREATE TABLE IF NOT EXISTS order_items (
  id INT AUTO_INCREMENT PRIMARY KEY,
  order_id INT NOT NULL,
  dish_id VARCHAR(10) NOT NULL,
  name VARCHAR(120) NOT NULL,
  unit_price DECIMAL(8,2) NOT NULL,
  quantity INT NOT NULL,
  FOREIGN KEY (order_id) REFERENCES orders(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS chat_messages (
  id INT AUTO_INCREMENT PRIMARY KEY,
  user_id INT NOT NULL,
  session_id VARCHAR(64) NOT NULL,
  role ENUM('user','assistant') NOT NULL,
  content TEXT NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  INDEX idx_chat_session (user_id, session_id)
);