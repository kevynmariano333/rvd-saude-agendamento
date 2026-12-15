-- Nomes de fornecedor gravados com o "&" ainda escapado ("JOHNSON &amp; JOHNSON").
-- Vinham de XML que escapa o "&" duas vezes; o leitor de XML passou a desfazer
-- até o fim, e esta migração corrige o que já estava gravado.
UPDATE `appointments` SET `invoiceSupplierName` = REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(`invoiceSupplierName`, '&amp;amp;', '&'), '&amp;', '&'), '&quot;', '"'), '&#39;', ''''), '&apos;', '''') WHERE `invoiceSupplierName` LIKE '%&%;%';--> statement-breakpoint
UPDATE `appointments` SET `serviceType` = REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(`serviceType`, '&amp;amp;', '&'), '&amp;', '&'), '&quot;', '"'), '&#39;', ''''), '&apos;', '''') WHERE `serviceType` LIKE '%&%;%';
