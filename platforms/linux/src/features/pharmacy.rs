use std::rc::Rc;

use gtk4::prelude::*;
use gtk4::{Box as GtkBox, DropDown, Orientation, ScrolledWindow};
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
    let card = section_card(&pharmacy_page, "Add product");
    let prod_name = entry("Product name");
    let prod_sku = entry("SKU");
    let prod_unit = entry("Unit (bottle, tablet, …)");
    let prod_buy = entry("Purchase price (THB)");
    let prod_sell = entry("Selling price (THB)");
    for field in [&prod_name, &prod_sku, &prod_unit, &prod_buy, &prod_sell] {
        card.append(field);
    }
    let prod_button = primary_button("Add product");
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
    card.append(&prod_button);
    let card = section_card(&pharmacy_page, "Receive stock");
    card.append(&pages.ph_product);
    let ph_supplier = entry("Supplier name");
    let ph_invoice = entry("Invoice number");
    let ph_batch = entry("Batch / lot number");
    let ph_expiry = entry("Expiry (YYYY-MM)");
    let ph_qty = entry("Quantity");
    let ph_cost = entry("Unit cost (THB)");
    for field in [
        &ph_supplier,
        &ph_invoice,
        &ph_batch,
        &ph_expiry,
        &ph_qty,
        &ph_cost,
    ] {
        card.append(field);
    }
    let ph_receive = primary_button("Receive stock");
    {
        let shared = state.clone();
        let pages = pages.clone();
        let fields = (
            pages.ph_product.clone(),
            ph_supplier.clone(),
            ph_invoice.clone(),
            ph_batch.clone(),
            ph_expiry.clone(),
            ph_qty.clone(),
            ph_cost.clone(),
        );
        ph_receive.connect_clicked(move |_| {
            let (_ph_product, ph_supplier, ph_invoice, ph_batch, ph_expiry, ph_qty, ph_cost) =
                &fields;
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
            let (product_id, track_batches, track_expiry) = {
                let borrowed = shared.borrow();
                let product = records(&borrowed.pharmacy, "products")
                    .get(pages.ph_product.selected() as usize)
                    .cloned();
                match product {
                    Some(product) => (
                        product
                            .get("id")
                            .and_then(Value::as_str)
                            .map(str::to_string),
                        product
                            .get("trackBatches")
                            .and_then(Value::as_bool)
                            .unwrap_or(true),
                        product
                            .get("trackExpiry")
                            .and_then(Value::as_bool)
                            .unwrap_or(true),
                    ),
                    None => (None, true, true),
                }
            };
            let Some(product_id) = product_id else {
                set_status(&pages, "⚠ Add a product first.");
                return;
            };
            let invoice = entry_text(ph_invoice).trim().to_string();
            if invoice.is_empty() {
                set_status(&pages, "⚠ Invoice number is required.");
                return;
            }
            if track_batches && entry_text(ph_batch).trim().is_empty() {
                set_status(&pages, "⚠ Batch / lot number is required.");
                return;
            }
            if track_expiry && entry_text(ph_expiry).trim().is_empty() {
                set_status(&pages, "⚠ Expiry (YYYY-MM) is required.");
                return;
            }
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
                "invoiceNumber": invoice,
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
    card.append(&ph_receive);
    let card = section_card(&pharmacy_page, "Sell / dispense");
    card.append(&pages.sell_product);
    let sell_kind = DropDown::from_strings(&["Retail sale", "Clinical dispensing"]);
    card.append(&sell_kind);
    let sell_qty = entry("Quantity");
    card.append(&sell_qty);
    let sell_button = primary_button("Sell / dispense");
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
    card.append(&sell_button);
    let card = section_card(&pharmacy_page, "Adjust stock");
    card.append(&pages.bat_product);
    let adj_delta = entry("Quantity delta (e.g. -2 or 5)");
    let adj_reason = entry("Reason");
    card.append(&adj_delta);
    card.append(&adj_reason);
    let adj_button = primary_button("Adjust stock");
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
    card.append(&adj_button);
    pharmacy_page
}
