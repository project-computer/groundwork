use std::rc::Rc;

use gtk4::prelude::*;
use gtk4::{Box as GtkBox, Button, DropDown, Orientation, ScrolledWindow, Separator};
use serde_json::{Value, json};

use crate::core::*;
use crate::ui::*;

pub fn build_pharmacy_page(state: &Shared, pages: &Rc<Pages>) -> GtkBox {
    // --- pharmacy ------------------------------------------------------------------
    let pharmacy_page = GtkBox::new(Orientation::Vertical, 10);
    pharmacy_page.set_margin_top(16);
    pharmacy_page.set_margin_bottom(16);
    pharmacy_page.set_margin_start(16);
    pharmacy_page.set_margin_end(16);
    pharmacy_page.append(&heading("Pharmacy"));
    let ph_scroll = ScrolledWindow::new();
    ph_scroll.set_vexpand(true);
    ph_scroll.set_size_request(-1, 150);
    ph_scroll.set_child(Some(&pages.products_list));
    pharmacy_page.append(&ph_scroll);
    pharmacy_page.append(&Separator::new(Orientation::Horizontal));
    pharmacy_page.append(&label("Add product:"));
    let prod_name = entry("Product name");
    let prod_sku = entry("SKU");
    let prod_unit = entry("Unit (bottle, tablet, …)");
    let prod_buy = entry("Purchase price (THB)");
    let prod_sell = entry("Selling price (THB)");
    for field in [&prod_name, &prod_sku, &prod_unit, &prod_buy, &prod_sell] {
        pharmacy_page.append(field);
    }
    let prod_button = Button::with_label("Add product");
    {
        let shared = state.clone();
        let pages = pages.clone();
        let fields = (
            prod_name.clone(),
            prod_sku.clone(),
            prod_unit.clone(),
            prod_buy.clone(),
            prod_sell.clone(),
        );
        prod_button.connect_clicked(move |_| {
            let (prod_name, prod_sku, prod_unit, prod_buy, prod_sell) = &fields;
            let buy = match baht_to_minor(&entry_text(prod_buy)) {
                Ok(value) => value,
                Err(error) => {
                    set_status(&pages, &format!("⚠ {error}"));
                    return;
                }
            };
            let sell = match baht_to_minor(&entry_text(prod_sell)) {
                Ok(value) => value,
                Err(error) => {
                    set_status(&pages, &format!("⚠ {error}"));
                    return;
                }
            };
            let action = json!({
                "type": "product.create",
                "product": {
                    "name": entry_text(prod_name).trim(),
                    "sku": entry_text(prod_sku).trim(),
                    "unit": entry_text(prod_unit).trim(),
                    "purchasePriceMinor": buy,
                    "sellingPriceMinor": sell,
                },
            });
            let mut guard = shared.borrow_mut();
            match guard.engine.apply_pharmacy_action(&action) {
                Ok(applied) => {
                    guard.pharmacy = applied["document"].clone();
                    drop(guard);
                    refresh(&pages, &shared);
                    set_status(&pages, "Product added.");
                }
                Err(error) => {
                    drop(guard);
                    set_status(&pages, &format!("⚠ {error}"));
                }
            }
        });
    }
    pharmacy_page.append(&prod_button);
    pharmacy_page.append(&Separator::new(Orientation::Horizontal));
    pharmacy_page.append(&label("Receive stock (creates a batch + ledger movement):"));
    pharmacy_page.append(&pages.ph_product);
    let ph_supplier = entry("Supplier name");
    let ph_batch = entry("Batch / lot number");
    let ph_expiry = entry("Expiry (YYYY-MM, optional)");
    let ph_qty = entry("Quantity");
    let ph_cost = entry("Unit cost (THB)");
    for field in [&ph_supplier, &ph_batch, &ph_expiry, &ph_qty, &ph_cost] {
        pharmacy_page.append(field);
    }
    let ph_receive = Button::with_label("Receive stock");
    {
        let shared = state.clone();
        let pages = pages.clone();
        let fields = (
            pages.ph_product.clone(),
            ph_supplier.clone(),
            ph_batch.clone(),
            ph_expiry.clone(),
            ph_qty.clone(),
            ph_cost.clone(),
        );
        ph_receive.connect_clicked(move |_| {
            let (_ph_product, ph_supplier, ph_batch, ph_expiry, ph_qty, ph_cost) = &fields;
            let quantity: f64 = match entry_text(ph_qty).trim().parse() {
                Ok(value) if value > 0.0 => value,
                _ => {
                    set_status(&pages, "⚠ Quantity must be a positive number.");
                    return;
                }
            };
            let unit_cost = match baht_to_minor(&entry_text(ph_cost)) {
                Ok(value) => value,
                Err(error) => {
                    set_status(&pages, &format!("⚠ {error}"));
                    return;
                }
            };
            let product_id = {
                let borrowed = shared.borrow();
                records(&borrowed.pharmacy, "products")
                    .get(pages.ph_product.selected() as usize)
                    .and_then(|p| p.get("id"))
                    .and_then(Value::as_str)
                    .map(str::to_string)
            };
            let Some(product_id) = product_id else {
                set_status(&pages, "⚠ Add a product first.");
                return;
            };
            let mut line = json!({
                "productId": product_id,
                "batchNumber": entry_text(ph_batch).trim(),
                "quantity": quantity,
                "unitCostMinor": unit_cost,
            });
            let expiry = entry_text(ph_expiry);
            if !expiry.trim().is_empty() {
                line["expiryDate"] = json!(expiry.trim());
            }
            let action = json!({
                "type": "purchase.receive",
                "supplierName": entry_text(ph_supplier).trim(),
                "lines": [line],
            });
            let mut guard = shared.borrow_mut();
            match guard.engine.apply_pharmacy_action(&action) {
                Ok(applied) => {
                    guard.pharmacy = applied["document"].clone();
                    drop(guard);
                    refresh(&pages, &shared);
                    set_status(&pages, "Stock received (FEFO batch created).");
                }
                Err(error) => {
                    drop(guard);
                    set_status(&pages, &format!("⚠ {error}"));
                }
            }
        });
    }
    pharmacy_page.append(&ph_receive);
    pharmacy_page.append(&Separator::new(Orientation::Horizontal));
    pharmacy_page.append(&label("Sell / dispense (FEFO allocation from the core):"));
    pharmacy_page.append(&pages.sell_product);
    let sell_kind = DropDown::from_strings(&["Retail sale", "Clinical dispensing"]);
    pharmacy_page.append(&sell_kind);
    let sell_qty = entry("Quantity");
    pharmacy_page.append(&sell_qty);
    let sell_button = Button::with_label("Sell / dispense");
    {
        let shared = state.clone();
        let pages = pages.clone();
        let fields = (
            pages.sell_product.clone(),
            sell_kind.clone(),
            sell_qty.clone(),
        );
        sell_button.connect_clicked(move |_| {
            let (_sell_product, sell_kind, sell_qty) = &fields;
            let quantity: f64 = match entry_text(sell_qty).trim().parse() {
                Ok(value) if value > 0.0 => value,
                _ => {
                    set_status(&pages, "⚠ Quantity must be a positive number.");
                    return;
                }
            };
            let product_id = {
                let borrowed = shared.borrow();
                records(&borrowed.pharmacy, "products")
                    .get(pages.sell_product.selected() as usize)
                    .and_then(|p| p.get("id"))
                    .and_then(Value::as_str)
                    .map(str::to_string)
            };
            let Some(product_id) = product_id else {
                set_status(&pages, "⚠ Add a product first.");
                return;
            };
            let action = json!({
                "type": "sale.dispense",
                "productId": product_id,
                "quantity": quantity,
                "kind": if sell_kind.selected() == 0 { "sale" } else { "dispensing" },
            });
            let mut guard = shared.borrow_mut();
            match guard.engine.apply_pharmacy_action(&action) {
                Ok(applied) => {
                    guard.pharmacy = applied["document"].clone();
                    drop(guard);
                    refresh(&pages, &shared);
                    set_status(&pages, "Stock moved (FEFO batches consumed).");
                }
                Err(error) => {
                    drop(guard);
                    set_status(&pages, &format!("⚠ {error}"));
                }
            }
        });
    }
    pharmacy_page.append(&sell_button);
    pharmacy_page.append(&Separator::new(Orientation::Horizontal));
    pharmacy_page.append(&label(
        "Adjust stock (ledger movement; quantity can be negative):",
    ));
    pharmacy_page.append(&pages.bat_product);
    let adj_delta = entry("Quantity delta (e.g. -2 or 5)");
    let adj_reason = entry("Reason");
    pharmacy_page.append(&adj_delta);
    pharmacy_page.append(&adj_reason);
    let adj_button = Button::with_label("Adjust stock");
    {
        let shared = state.clone();
        let pages_clone = pages.clone();
        let adj_delta = adj_delta.clone();
        let adj_reason = adj_reason.clone();
        adj_button.connect_clicked(move |_| {
            let index = pages_clone.bat_product.selected() as usize;
            let batch_id = pages_clone.bat_ids.borrow().get(index).cloned();
            let Some(batch_id) = batch_id else {
                set_status(&pages_clone, "⚠ Receive stock into a batch first.");
                return;
            };
            let delta: f64 = match entry_text(&adj_delta).trim().parse() {
                Ok(value) => value,
                Err(_) => {
                    set_status(&pages_clone, "⚠ Delta must be a number.");
                    return;
                }
            };
            let action = json!({
                "type": "stock.adjust",
                "batchId": batch_id,
                "delta": delta,
                "reason": entry_text(&adj_reason).trim(),
            });
            let mut guard = shared.borrow_mut();
            match guard.engine.apply_pharmacy_action(&action) {
                Ok(applied) => {
                    guard.pharmacy = applied["document"].clone();
                    drop(guard);
                    refresh(&pages_clone, &shared);
                    set_status(&pages_clone, "Stock adjusted.");
                }
                Err(error) => {
                    drop(guard);
                    set_status(&pages_clone, &format!("⚠ {error}"));
                }
            }
        });
    }
    pharmacy_page.append(&adj_button);
    pharmacy_page
}
