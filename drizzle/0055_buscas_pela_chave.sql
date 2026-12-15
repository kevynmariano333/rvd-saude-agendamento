CREATE TABLE `buscas_pela_chave` (
	`id` int AUTO_INCREMENT NOT NULL,
	`chave` varchar(50) NOT NULL,
	`dia` varchar(10) NOT NULL,
	`userId` int NOT NULL,
	`createdAt` timestamp NOT NULL DEFAULT (now()),
	CONSTRAINT `buscas_pela_chave_id` PRIMARY KEY(`id`),
	CONSTRAINT `buscas_pela_chave_chave_dia_unique` UNIQUE(`chave`,`dia`)
);
--> statement-breakpoint
CREATE INDEX `buscas_pela_chave_dia_idx` ON `buscas_pela_chave` (`dia`);