/* InvoiceLedger Mini — extraction templates (ported from InvoiceLedger Local core/templates.json) */
window.InvoiceLedgerTemplates = {
  "version": "1.0.0",
  "mode_detection": {
    "packing_list_keywords": [
      "packing list",
      "packing slip",
      "package list",
      "packing list no",
      "total packages",
      "total cartons",
      "total gross weight",
      "total net weight",
      "gross weight",
      "net weight",
      "total volume",
      "cbm"
    ],
    "invoice_keywords": [
      "commercial invoice",
      "tax invoice",
      "invoice number",
      "invoice no",
      "amount due",
      "balance due",
      "grand total",
      "subtotal",
      "unit price",
      "bill to"
    ]
  },
  "currencies": {
    "codes": [
      "USD",
      "EUR",
      "GBP",
      "CNY",
      "RMB",
      "JPY",
      "CAD",
      "AUD",
      "CHF",
      "HKD",
      "SGD"
    ],
    "code_normalization": {
      "RMB": "CNY"
    },
    "symbol_map": [
      [
        "US$",
        "USD"
      ],
      [
        "CA$",
        "CAD"
      ],
      [
        "A$",
        "AUD"
      ],
      [
        "HK$",
        "HKD"
      ],
      [
        "S$",
        "SGD"
      ],
      [
        "CN¥",
        "CNY"
      ],
      [
        "€",
        "EUR"
      ],
      [
        "£",
        "GBP"
      ],
      [
        "$",
        "USD"
      ],
      [
        "¥",
        "JPY"
      ]
    ]
  },
  "invoice_fields": {
    "invoice_number": [
      "(?:Invoice\\s*(?:Number|No\\.?|#)|Inv\\.?\\s*(?:No\\.?|#))\\s*[:\\-]?\\s*([A-Za-z0-9][A-Za-z0-9\\-_/]{2,34})",
      "\\b(INV[-_/][0-9]{2,4}[-_/][A-Za-z0-9\\-_]+)\\b"
    ],
    "issue_date": [
      "(?:Issue\\s*Date|Invoice\\s*Date|Date\\s*of\\s*Issue|Billing\\s*Date|Date)\\s*[:\\-]?\\s*([0-9]{4}[\\-/\\.][0-9]{1,2}[\\-/\\.][0-9]{1,2}|[0-9]{1,2}[\\-/\\.][0-9]{1,2}[\\-/\\.][0-9]{2,4}|[A-Za-z]{3,9}\\s+[0-9]{1,2},?\\s+[0-9]{4}|[0-9]{1,2}\\s+[A-Za-z]{3,9}\\s+[0-9]{4})"
    ],
    "due_date": [
      "(?:Due\\s*Date|Payment\\s*Due|Pay\\s*By|Due\\s*On)\\s*[:\\-]?\\s*([0-9]{4}[\\-/\\.][0-9]{1,2}[\\-/\\.][0-9]{1,2}|[0-9]{1,2}[\\-/\\.][0-9]{1,2}[\\-/\\.][0-9]{2,4}|[A-Za-z]{3,9}\\s+[0-9]{1,2},?\\s+[0-9]{4}|[0-9]{1,2}\\s+[A-Za-z]{3,9}\\s+[0-9]{4})"
    ],
    "vendor_name": [
      "(?:Vendor\\s*Name|Vendor|Supplier|Seller|From)\\s*[:\\-]\\s*([^\\n\\r]{2,80})"
    ],
    "bill_to": [
      "(?:Bill\\s*To|Billed\\s*To|Sold\\s*To|Customer|Buyer)\\s*[:\\-]\\s*([^\\n\\r]{2,80})"
    ],
    "po_number": [
      "(?:P\\.?O\\.?\\s*(?:Number|No\\.?|#)?|Purchase\\s*Order(?:\\s*No\\.?)?|Order\\s*Ref)\\s*[:\\-]\\s*([^\\n\\r]{2,45})"
    ],
    "subtotal": [
      "(?:Sub[\\s\\-]?total|Net\\s*Subtotal|Total\\s*Excl\\.?\\s*(?:Tax|VAT))\\s*[:\\-]?\\s*(?:[A-Z]{3}\\s*)?[€£$¥·\\?\\ufffd]?\\s*([\\(\\-]?[0-9][0-9,\\.'\\s]*[0-9\\)])"
    ],
    "tax_vat": [
      "(?:Tax\\s*/\\s*VAT|Sales\\s*Tax|VAT(?:\\s*\\([0-9.%]+\\))?|GST|HST|Tax(?:\\s*\\([0-9.%]+\\))?)\\s*[:\\-]?\\s*(?:[A-Z]{3}\\s*)?[€£$¥·\\?\\ufffd]?\\s*([\\(\\-]?[0-9][0-9,\\.'\\s]*[0-9\\)]|0(?:\\.00)?)"
    ],
    "discount": [
      "(?:Less\\s*Discount|Discount)\\s*[:\\-]?\\s*(?:[A-Z]{3}\\s*)?[\\-\\(]?[€£$¥·\\?\\ufffd]?\\s*([0-9][0-9,\\.'\\s]*[0-9\\)]|0(?:\\.00)?)"
    ],
    "shipping": [
      "(?:Shipping\\s*&\\s*Handling|Shipping|Freight|Delivery\\s*Charge|Postage)\\s*[:\\-]?\\s*(?:[A-Z]{3}\\s*)?[€£$¥·\\?\\ufffd]?\\s*([\\(\\-]?[0-9][0-9,\\.'\\s]*[0-9\\)]|0(?:\\.00)?)"
    ],
    "grand_total": [
      "(?:Grand\\s*Total|Invoice\\s*Total|Total\\s*Due|Amount\\s*Due|Balance\\s*Due|Total\\s*Amount|TOTAL\\s*DUE)\\s*[:\\-]?\\s*(?:[A-Z]{3}\\s*)?[€£$¥·\\?\\ufffd]?\\s*([\\(\\-]?[0-9][0-9,\\.'\\s]*[0-9\\)])"
    ]
  },
  "packing_list_fields": {
    "packing_list_no": [
      "(?:Packing\\s*List\\s*(?:Number|No\\.?|#)|Packing\\s*Slip\\s*(?:No\\.?|#)|P/?L\\s*(?:No\\.?|#))\\s*[:\\-]?\\s*([A-Za-z0-9][A-Za-z0-9\\-_/]{2,34})",
      "\\b(PL[-_/][0-9]{2,4}[-_/][A-Za-z0-9\\-_]+)\\b"
    ],
    "issue_date": [
      "(?:Packing\\s*Date|Ship\\s*Date|Issue\\s*Date|Date)\\s*[:\\-]?\\s*([0-9]{4}[\\-/\\.][0-9]{1,2}[\\-/\\.][0-9]{1,2}|[0-9]{1,2}[\\-/\\.][0-9]{1,2}[\\-/\\.][0-9]{2,4}|[A-Za-z]{3,9}\\s+[0-9]{1,2},?\\s+[0-9]{4})"
    ],
    "po_number": [
      "(?:P\\.?O\\.?\\s*(?:Number|No\\.?|#)?|Purchase\\s*Order|Contract\\s*No\\.?)\\s*[:\\-]\\s*([^\\n\\r]{2,45})"
    ],
    "shipper": [
      "(?:Shipper|Exporter|From|Sender)\\s*[:\\-]\\s*([^\\n\\r]{2,80})"
    ],
    "consignee": [
      "(?:Consignee|Ship\\s*To|Deliver\\s*To|Importer)\\s*[:\\-]\\s*([^\\n\\r]{2,80})"
    ],
    "total_packages": [
      "(?:Total\\s*Packages|Total\\s*Cartons|Total\\s*CTNS|Total\\s*Pkgs)\\s*[:\\-]?\\s*([0-9][0-9,]*)(?:\\s*(?:CTNS|Cartons|Pkgs|Packages|Boxes))?"
    ],
    "total_net_weight": [
      "(?:Total\\s*Net\\s*Weight|Total\\s*N\\.?W\\.?)\\s*(?:\\([A-Za-z]+\\))?\\s*[:\\-]?\\s*([0-9][0-9,\\.]*)(?:\\s*(?:KGS?|LBS?))?"
    ],
    "total_gross_weight": [
      "(?:Total\\s*Gross\\s*Weight|Total\\s*G\\.?W\\.?)\\s*(?:\\([A-Za-z]+\\))?\\s*[:\\-]?\\s*([0-9][0-9,\\.]*)(?:\\s*(?:KGS?|LBS?))?"
    ],
    "total_volume_cbm": [
      "(?:Total\\s*Volume(?:\\s*\\(CBM\\))?|Total\\s*CBM|Total\\s*Measurement)\\s*(?:\\([A-Za-z0-9³]+\\))?\\s*[:\\-]?\\s*([0-9][0-9,\\.]*)(?:\\s*(?:CBM|M3|m³))?"
    ]
  },
  "table_columns": {
    "invoice": {
      "sku": [
        "sku",
        "item",
        "item code",
        "item no",
        "item #",
        "part no",
        "product code",
        "code",
        "sku/item"
      ],
      "description": [
        "description",
        "item description",
        "product description",
        "service",
        "particulars",
        "details",
        "goods"
      ],
      "qty": [
        "qty",
        "quantity",
        "units",
        "pcs",
        "hours"
      ],
      "unit_price": [
        "unit price",
        "price",
        "rate",
        "unit cost",
        "unit rate"
      ],
      "line_total": [
        "line total",
        "amount",
        "total",
        "ext price",
        "extended price",
        "line amount",
        "net amount"
      ]
    },
    "packing_list": {
      "sku": [
        "sku",
        "item",
        "item code",
        "item no",
        "item #",
        "part no",
        "product code",
        "sku/item",
        "marks"
      ],
      "description": [
        "description",
        "description of goods",
        "item description",
        "product",
        "goods",
        "particulars"
      ],
      "qty": [
        "qty",
        "quantity",
        "pcs",
        "total pcs",
        "units"
      ],
      "cartons": [
        "cartons",
        "ctns",
        "carton qty",
        "packages",
        "pkgs",
        "boxes"
      ],
      "net_weight": [
        "net weight",
        "n.w.",
        "n.w. (kg)",
        "nw (kg)",
        "net wt",
        "net weight (kg)"
      ],
      "gross_weight": [
        "gross weight",
        "g.w.",
        "g.w. (kg)",
        "gw (kg)",
        "gross wt",
        "gross weight (kg)",
        "weight"
      ],
      "volume_cbm": [
        "volume (cbm)",
        "cbm",
        "volume",
        "vol (cbm)",
        "meas (cbm)",
        "measurement",
        "m3"
      ]
    }
  },
  "summary_stop_keywords": [
    "subtotal",
    "sub-total",
    "tax/vat",
    "sales tax",
    "grand total",
    "amount due",
    "balance due",
    "total due",
    "total packages",
    "total cartons",
    "total net weight",
    "total gross weight",
    "total volume",
    "payment terms",
    "bank details",
    "wire instructions"
  ],
  "vendor_profiles": [
    {
      "name": "European Commercial VAT Profile",
      "match_keywords": [
        "vat reg",
        "iban",
        "reverse charge"
      ],
      "default_currency": "EUR",
      "invoice_fields": {
        "tax_vat": [
          "(?:VAT|MwSt|TVA|IVA)(?:\\s*[0-9]{1,2}(?:\\.[0-9]+)?%)?\\s*[:\\-]?\\s*[€£$]?\\s*([0-9][0-9,\\.]*)"
        ]
      }
    },
    {
      "name": "Cross-Border Freight & FBA Logistics Profile",
      "match_keywords": [
        "fba shipment",
        "container no",
        "port of loading"
      ],
      "packing_list_fields": {
        "packing_list_no": [
          "(?:Shipment\\s*ID|Packing\\s*List\\s*No\\.?)\\s*[:\\-]?\\s*([A-Za-z0-9\\-_]{4,35})"
        ]
      }
    }
  ]
};
