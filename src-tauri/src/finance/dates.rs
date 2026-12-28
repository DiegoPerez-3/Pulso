use super::LedgerResult;
use chrono::{Datelike, Duration, Months, NaiveDate};

pub(super) fn parse(value: &str) -> LedgerResult<NaiveDate> {
    let date = NaiveDate::parse_from_str(value, "%Y-%m-%d").ok();
    date.filter(|d| (1..=9998).contains(&d.year()) && d.to_string() == value)
        .ok_or_else(|| "Ingresá una fecha válida (AAAA-MM-DD).".into())
}

pub(super) fn period_start(date: NaiveDate) -> NaiveDate {
    date.with_day(1)
        .expect("El primer día existe en todos los meses")
}

pub(super) fn period(date: NaiveDate) -> String {
    date.format("%Y-%m").to_string()
}

pub(super) fn add_months(date: NaiveDate, months: u32) -> LedgerResult<NaiveDate> {
    date.checked_add_months(Months::new(months))
        .filter(|d| d.year() <= 9999)
        .ok_or_else(|| "La próxima fecha queda fuera del calendario.".into())
}

pub(super) fn due_in_month(month: NaiveDate, day: u32) -> LedgerResult<NaiveDate> {
    let start = period_start(month);
    let end = add_months(start, 1)? - Duration::days(1);
    start
        .with_day(day.min(end.day()))
        .ok_or_else(|| "Día de cobro inválido.".into())
}

pub(super) fn shift_month(month: NaiveDate, offset: i32) -> LedgerResult<NaiveDate> {
    if offset >= 0 {
        return add_months(month, offset as u32);
    }
    month
        .checked_sub_months(Months::new(offset.unsigned_abs()))
        .filter(|d| d.year() > 0)
        .ok_or_else(|| "El período queda fuera del calendario.".into())
}
