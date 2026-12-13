/**
 * Duplicate database indexes.
 *
 * Over time many scripts created the SAME index under different names
 * (e.g. idx_arrivals_slno and idx_arrivals_sl_no). Every extra index slows
 * down every INSERT/UPDATE and wastes disk, and gives no read benefit.
 *
 * RETIRED maps a duplicate name -> the name we keep.
 *  - migration 159 drops a retired index ONLY if its keeper exists (same definition)
 *  - guardIndexCreation() stops startup scripts from re-creating a retired
 *    index when its keeper already exists.
 */

const RETIRED = {
  idx_arrivals_admin_approved: 'idx_arrivals_admin_approved_by',
  idx_arrivals_outturn: 'idx_arrivals_outturn_id',
  idx_arrivals_sl_no: 'idx_arrivals_slno',
  idx_arrivals_status_admin_date: 'idx_arrivals_approved_admin',
  idx_cooking_reports_sample_entry: 'idx_cr_sample_entry_status',
  idx_hamali_created_by_v3: 'idx_hamali_entries_created_by',
  idx_hamali_date_v3: 'idx_hamali_entries_date',
  idx_inventory_quality_lorry_transit_detail_id: 'idx_inv_quality_ltd_id',
  idx_inventory_quality_status: 'idx_inv_quality_status',
  idx_kunchinittus_closed_v2: 'kunchinittus_is_closed',
  idx_kunchinittus_is_closed: 'kunchinittus_is_closed',
  idx_kunchinittus_name: 'kunchinittus_name',
  idx_kunchinittus_name_v2: 'kunchinittus_name',
  idx_lot_allotments_supervisor: 'idx_la_supervisor_id',
  idx_opening_bal_date_v2: 'idx_opening_balances_date',
  idx_opening_kunchinittu_v3: 'idx_opening_balances_kunchinittu',
  idx_opening_manual_v3: 'idx_opening_balances_is_manual',
  idx_outturns_cleared_v2: 'idx_outturns_is_cleared',
  idx_paddy_hamali_arrival_v2: 'idx_paddy_hamali_entries_arrival',
  idx_paddy_hamali_status_v2: 'idx_paddy_hamali_entries_status',
  idx_physical_inspections_lot_allotment: 'idx_pi_lot_allotment',
  idx_quality_parameters_sample_entry: 'idx_qp_sample_entry_cover',
  idx_rice_hamali_active_v3: 'idx_rice_hamali_entries_active',
  idx_rice_hamali_created_at_v3: 'idx_rice_hamali_entries_created_at',
  idx_rice_hamali_entry_type_v3: 'idx_rice_hamali_entries_entry_type',
  idx_rice_hamali_production_v2: 'idx_rice_hamali_entries_rice_production',
  idx_rice_hamali_status_v2: 'idx_rice_hamali_entries_status',
  idx_rice_hamali_stock_movement_v3: 'idx_rice_hamali_entries_rice_stock_movement',
  idx_rice_prod_date_v2: 'idx_rice_productions_date',
  idx_rice_prod_status_v2: 'idx_rice_productions_status',
  idx_rice_productions_movement_type: 'idx_rice_productions_movement',
  idx_rice_productions_outturn_id: 'idx_rice_productions_outturn',
  idx_rice_productions_product_type: 'idx_rice_productions_type',
  idx_rice_stock_movements_outturn_id: 'idx_rice_movements_outturn',
  idx_rice_stock_status_v2: 'idx_rice_stock_movements_status',
  idx_rice_stock_type_v2: 'idx_rice_stock_movements_type',
  idx_rice_stock_variety_v3: 'idx_rice_stock_movements_variety',
  idx_sample_entries_broker_name: 'idx_sample_entries_broker',
  idx_sample_entries_workflow_status: 'idx_sample_entries_status',
  idx_se_location: 'idx_sample_entries_location',
  idx_se_party_name: 'idx_sample_entries_party',
  idx_users_role: 'users_role',
  idx_users_username: 'users_username',
  idx_varieties_name: 'varieties_name'
};

const CREATE_INDEX_RE = /^\s*CREATE\s+(?:UNIQUE\s+)?INDEX\s+(?:CONCURRENTLY\s+)?(?:IF\s+NOT\s+EXISTS\s+)?"?([A-Za-z0-9_]+)"?\s+ON\s/i;

function guardIndexCreation(sequelize) {
  const originalQuery = sequelize.query.bind(sequelize);
  sequelize.query = async function guardedQuery(sql, options) {
    if (typeof sql === 'string') {
      const match = sql.match(CREATE_INDEX_RE);
      const keeper = match && RETIRED[match[1]];
      if (keeper) {
        const rows = await originalQuery(
          "SELECT 1 FROM pg_indexes WHERE schemaname = 'public' AND indexname = :keeper",
          { replacements: { keeper }, type: sequelize.QueryTypes.SELECT }
        );
        if (rows.length > 0) return [[], 0]; // equivalent index already exists
      }
    }
    return originalQuery(sql, options);
  };
}

module.exports = { RETIRED, guardIndexCreation };
