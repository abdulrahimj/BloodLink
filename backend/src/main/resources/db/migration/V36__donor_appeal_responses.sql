alter table notifications
    add column appeal_response varchar(16),
    add column appeal_response_reason varchar(500);

update notifications
set appeal_response = 'ACCEPTED'
where type = 'DONATION_APPEAL' and accepted = true;
