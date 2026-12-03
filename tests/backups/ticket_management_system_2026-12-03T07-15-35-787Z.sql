-- MySQL dump 10.13  Distrib 8.0.46, for Win64 (x86_64)
--
-- Host: 172.24.4.204    Database: ticket_management_system
-- ------------------------------------------------------
-- Server version	8.0.45

/*!40101 SET @OLD_CHARACTER_SET_CLIENT=@@CHARACTER_SET_CLIENT */;
/*!40101 SET @OLD_CHARACTER_SET_RESULTS=@@CHARACTER_SET_RESULTS */;
/*!40101 SET @OLD_COLLATION_CONNECTION=@@COLLATION_CONNECTION */;
/*!50503 SET NAMES utf8mb4 */;
/*!40103 SET @OLD_TIME_ZONE=@@TIME_ZONE */;
/*!40103 SET TIME_ZONE='+00:00' */;
/*!40014 SET @OLD_UNIQUE_CHECKS=@@UNIQUE_CHECKS, UNIQUE_CHECKS=0 */;
/*!40014 SET @OLD_FOREIGN_KEY_CHECKS=@@FOREIGN_KEY_CHECKS, FOREIGN_KEY_CHECKS=0 */;
/*!40101 SET @OLD_SQL_MODE=@@SQL_MODE, SQL_MODE='NO_AUTO_VALUE_ON_ZERO' */;
/*!40111 SET @OLD_SQL_NOTES=@@SQL_NOTES, SQL_NOTES=0 */;

--
-- Current Database: `ticket_management_system`
--

CREATE DATABASE /*!32312 IF NOT EXISTS*/ `ticket_management_system` /*!40100 DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci */ /*!80016 DEFAULT ENCRYPTION='N' */;

USE `ticket_management_system`;

--
-- Table structure for table `email_poll_state`
--

DROP TABLE IF EXISTS `email_poll_state`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `email_poll_state` (
  `mailbox_key` varchar(255) COLLATE utf8mb4_unicode_ci NOT NULL,
  `last_checked_at` datetime(3) NOT NULL,
  `updated_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  `delta_link` text COLLATE utf8mb4_unicode_ci,
  `sync_status` enum('not_started','initial_sync','completed','failed') COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'not_started',
  PRIMARY KEY (`mailbox_key`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `email_poll_state`
--

LOCK TABLES `email_poll_state` WRITE;
/*!40000 ALTER TABLE `email_poll_state` DISABLE KEYS */;
INSERT INTO `email_poll_state` VALUES ('outlook-inbox','2026-12-02 13:55:08.479','2026-12-02 15:55:08.479','https://graph.microsoft.com/v1.0/me/mailFolders(\'inbox\')/messages/delta?$deltatoken=GpfmEUfGTQLKhYJrytuF2jOB4BJMqqh3TKU2Wjny11pCXltacFLjcAVQFLspuyeexsT2bFPEBq0IbZcnA56dwo9avoYa-dxCx_lK2xMdh7bzyTvnzGlf11Os5tKWZ7RTKv6R1ld5oNG9eB6fdIu7_-fogitxJSXJhazcM52OwUed6U64tlrxBEhQdehURy21.IvwWeTis6BUCeoh-YkdrX72sSe1_lZJ80v9_XVN-c_0','completed');
/*!40000 ALTER TABLE `email_poll_state` ENABLE KEYS */;
UNLOCK TABLES;

--
-- Table structure for table `email_polling_messages`
--

DROP TABLE IF EXISTS `email_polling_messages`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `email_polling_messages` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `graph_message_id` varchar(512) COLLATE utf8mb4_unicode_ci NOT NULL,
  `sender_email` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `subject` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `received_at` datetime DEFAULT NULL,
  `detection_status` enum('baseline','detected') COLLATE utf8mb4_unicode_ci NOT NULL,
  `first_seen_at` timestamp NULL DEFAULT CURRENT_TIMESTAMP,
  `sender_validation_status` enum('not_checked','approved','rejected') COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'not_checked',
  `processing_status` enum('not_started','pending','ticket_created','rejected','failed') COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'not_started',
  `processing_error` text COLLATE utf8mb4_unicode_ci,
  `retry_count` int unsigned NOT NULL DEFAULT '0',
  `last_attempt_at` datetime DEFAULT NULL,
  `retry_claim_token` char(36) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `retry_claimed_at` datetime DEFAULT NULL,
  `retry_claim_expires_at` datetime DEFAULT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `graph_message_id` (`graph_message_id`),
  KEY `idx_detection_status` (`detection_status`),
  KEY `idx_received_at` (`received_at`),
  KEY `idx_retry_claim` (`processing_status`,`sender_validation_status`,`detection_status`,`retry_count`,`retry_claim_expires_at`)
) ENGINE=InnoDB AUTO_INCREMENT=63 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `email_polling_messages`
--

LOCK TABLES `email_polling_messages` WRITE;
/*!40000 ALTER TABLE `email_polling_messages` DISABLE KEYS */;
INSERT INTO `email_polling_messages` VALUES (1,'AQMkADAwATM3ZmYAZS0yOTdiLTM1ZmMtMDACLTAwCgBGAAADAo2Pmn_19EOcRQm4I8QadwcAbqLt_KXIiUuwbJVCp5gEXAAAAgEMAAAAbqLt_KXIiUuwbJVCp5gEXAAGWo5xywAAAA==','princely.makhwara@capaciti.org.za','TESTING ','2026-12-01 12:19:59','baseline','2026-12-01 12:49:14','not_checked','not_started',NULL,0,NULL,NULL,NULL,NULL),(2,'AQMkADAwATM3ZmYAZS0yOTdiLTM1ZmMtMDACLTAwCgBGAAADAo2Pmn_19EOcRQm4I8QadwcAbqLt_KXIiUuwbJVCp5gEXAAAAgEMAAAAbqLt_KXIiUuwbJVCp5gEXAAGWo5xygAAAA==','princely.makhwara@capaciti.org.za','[TMS TEST] Outlook mailbox verification','2026-12-01 09:45:46','baseline','2026-12-01 12:49:14','not_checked','not_started',NULL,0,NULL,NULL,NULL,NULL),(3,'AQMkADAwATM3ZmYAZS0yOTdiLTM1ZmMtMDACLTAwCgBGAAADAo2Pmn_19EOcRQm4I8QadwcAbqLt_KXIiUuwbJVCp5gEXAAAAgEMAAAAbqLt_KXIiUuwbJVCp5gEXAAAAJCZqJcAAAA=','member_services@outlook.com','Please sign in to your Outlook.com account','2020-09-20 01:21:50','baseline','2026-12-01 12:49:14','not_checked','not_started',NULL,0,NULL,NULL,NULL,NULL),(4,'AQMkADAwATM3ZmYAZS0yOTdiLTM1ZmMtMDACLTAwCgBGAAADAo2Pmn_19EOcRQm4I8QadwcAbqLt_KXIiUuwbJVCp5gEXAAAAgEMAAAAbqLt_KXIiUuwbJVCp5gEXAAAAIGlFpEAAAA=','member_services@outlook.com','Please sign in to your Outlook.com account','2020-08-25 09:34:20','baseline','2026-12-01 12:49:14','not_checked','not_started',NULL,0,NULL,NULL,NULL,NULL),(5,'AQMkADAwATM3ZmYAZS0yOTdiLTM1ZmMtMDACLTAwCgBGAAADAo2Pmn_19EOcRQm4I8QadwcAbqLt_KXIiUuwbJVCp5gEXAAAAgEMAAAAbqLt_KXIiUuwbJVCp5gEXAAAAGDJ62IAAAA=','member_services@outlook.com','Please sign in to your Outlook.com account','2020-07-06 17:04:47','baseline','2026-12-01 12:49:17','not_checked','not_started',NULL,0,NULL,NULL,NULL,NULL),(6,'AQMkADAwATM3ZmYAZS0yOTdiLTM1ZmMtMDACLTAwCgBGAAADAo2Pmn_19EOcRQm4I8QadwcAbqLt_KXIiUuwbJVCp5gEXAAAAgEMAAAAbqLt_KXIiUuwbJVCp5gEXAAAAGDJ610AAAA=','member_services@outlook.com','Please sign in to your Outlook.com account','2020-07-06 17:02:40','baseline','2026-12-01 12:49:17','not_checked','not_started',NULL,0,NULL,NULL,NULL,NULL),(7,'AQMkADAwATM3ZmYAZS0yOTdiLTM1ZmMtMDACLTAwCgBGAAADAo2Pmn_19EOcRQm4I8QadwcAbqLt_KXIiUuwbJVCp5gEXAAAAgEMAAAAbqLt_KXIiUuwbJVCp5gEXAAAAGDJ61wAAAA=','member_services@outlook.com','Please sign in to your Outlook.com account','2020-07-06 16:59:38','baseline','2026-12-01 12:49:17','not_checked','not_started',NULL,0,NULL,NULL,NULL,NULL),(8,'AQMkADAwATM3ZmYAZS0yOTdiLTM1ZmMtMDACLTAwCgBGAAADAo2Pmn_19EOcRQm4I8QadwcAbqLt_KXIiUuwbJVCp5gEXAAAAgEMAAAAbqLt_KXIiUuwbJVCp5gEXAAGWo5xzAAAAA==','princely.makhwara@capaciti.org.za','TMS PERSISTENT TRACKING TEST','2026-12-01 12:42:09','detected','2026-12-01 12:52:15','not_checked','not_started',NULL,0,NULL,NULL,NULL,NULL),(9,'AQMkADAwATM3ZmYAZS0yOTdiLTM1ZmMtMDACLTAwCgBGAAADAo2Pmn_19EOcRQm4I8QadwcAbqLt_KXIiUuwbJVCp5gEXAAAAgEMAAAAbqLt_KXIiUuwbJVCp5gEXAAGWo5xzQAAAA==','princely.makhwara@capaciti.org.za','TMS DELTA QUERY TEST','2026-12-01 13:02:36','detected','2026-12-01 13:12:44','not_checked','not_started',NULL,0,NULL,NULL,NULL,NULL),(10,'AQMkADAwATM3ZmYAZS0yOTdiLTM1ZmMtMDACLTAwCgBGAAADAo2Pmn_19EOcRQm4I8QadwcAbqLt_KXIiUuwbJVCp5gEXAAAAgEMAAAAbqLt_KXIiUuwbJVCp5gEXAAGWo5xzgAAAA==','princely.makhwara@capaciti.org.za','TMS RECOVERY TEST EMAIL','2026-12-01 13:13:09','detected','2026-12-01 13:23:27','not_checked','not_started',NULL,0,NULL,NULL,NULL,NULL),(11,'AQMkADAwATM3ZmYAZS0yOTdiLTM1ZmMtMDACLTAwCgBGAAADAo2Pmn_19EOcRQm4I8QadwcAbqLt_KXIiUuwbJVCp5gEXAAAAgEMAAAAbqLt_KXIiUuwbJVCp5gEXAAGWo5xzwAAAA==','princely.makhwara@capaciti.org.za','TESTING THE SYSTEM','2026-12-01 13:41:30','detected','2026-12-01 13:51:55','not_checked','not_started',NULL,0,NULL,NULL,NULL,NULL),(12,'AQMkADAwATM3ZmYAZS0yOTdiLTM1ZmMtMDACLTAwCgBGAAADAo2Pmn_19EOcRQm4I8QadwcAbqLt_KXIiUuwbJVCp5gEXAAAAgEMAAAAbqLt_KXIiUuwbJVCp5gEXAAGW2ymbQAAAA==','princely.makhwara@capaciti.org.za','TMS NORMAL POLLING TEST 02','2026-12-02 06:25:51','detected','2026-12-02 06:46:51','not_checked','not_started',NULL,0,NULL,NULL,NULL,NULL),(13,'AQMkADAwATM3ZmYAZS0yOTdiLTM1ZmMtMDACLTAwCgBGAAADAo2Pmn_19EOcRQm4I8QadwcAbqLt_KXIiUuwbJVCp5gEXAAAAgEMAAAAbqLt_KXIiUuwbJVCp5gEXAAGW2ymbgAAAA==','princelymakhwara@gmail.com','Testing','2026-12-02 06:53:29','detected','2026-12-02 07:03:37','not_checked','not_started',NULL,0,NULL,NULL,NULL,NULL),(14,'AQMkADAwATM3ZmYAZS0yOTdiLTM1ZmMtMDACLTAwCgBGAAADAo2Pmn_19EOcRQm4I8QadwcAbqLt_KXIiUuwbJVCp5gEXAAAAgEMAAAAbqLt_KXIiUuwbJVCp5gEXAAGW2ymbwAAAA==','sinawo.mthiyane@capaciti.org.za','Testing','2026-12-02 06:57:13','detected','2026-12-02 07:07:38','not_checked','not_started',NULL,0,NULL,NULL,NULL,NULL),(15,'AQMkADAwATM3ZmYAZS0yOTdiLTM1ZmMtMDACLTAwCgBGAAADAo2Pmn_19EOcRQm4I8QadwcAbqLt_KXIiUuwbJVCp5gEXAAAAgEMAAAAbqLt_KXIiUuwbJVCp5gEXAAGW2ymcAAAAA==','sinawo.mthiyane@capaciti.org.za','TMS AUTOMATIC TICKET CREATION TEST','2026-12-02 07:10:04','detected','2026-12-02 07:20:04','approved','ticket_created',NULL,0,NULL,NULL,NULL,NULL),(16,'AQMkADAwATM3ZmYAZS0yOTdiLTM1ZmMtMDACLTAwCgBGAAADAo2Pmn_19EOcRQm4I8QadwcAbqLt_KXIiUuwbJVCp5gEXAAAAgEMAAAAbqLt_KXIiUuwbJVCp5gEXAAGW2ymcQAAAA==','princelymakhwara@gmail.com','TMS UNAUTHORISED SENDER TEST','2026-12-02 07:18:31','detected','2026-12-02 07:28:48','rejected','rejected','Sender domain is not authorised.',0,NULL,NULL,NULL,NULL),(45,'AQMkADAwATM3ZmYAZS0yOTdiLTM1ZmMtMDACLTAwCgBGAAADAo2Pmn_19EOcRQm4I8QadwcAbqLt_KXIiUuwbJVCp5gEXAAAAgEMAAAAbqLt_KXIiUuwbJVCp5gEXAAGW2ymcgAAAA==','princely.makhwara@capaciti.org.za','TMS NOTIFICATION INTEGRATION TEST 20261202','2026-12-02 11:30:32','detected','2026-12-02 11:40:33','approved','ticket_created',NULL,1,'2026-12-02 11:40:33',NULL,NULL,NULL),(46,'AQMkADAwATM3ZmYAZS0yOTdiLTM1ZmMtMDACLTAwCgBGAAADAo2Pmn_19EOcRQm4I8QadwcAbqLt_KXIiUuwbJVCp5gEXAAAAgEMAAAAbqLt_KXIiUuwbJVCp5gEXAAGW2ymcwAAAA==','princely.makhwara@capaciti.org.za','TMS NOTIFICATION INTEGRATION TEST 20261202','2026-12-02 11:33:24','detected','2026-12-02 11:43:33','approved','ticket_created',NULL,1,'2026-12-02 11:43:33',NULL,NULL,NULL),(47,'AQMkADAwATM3ZmYAZS0yOTdiLTM1ZmMtMDACLTAwCgBGAAADAo2Pmn_19EOcRQm4I8QadwcAbqLt_KXIiUuwbJVCp5gEXAAAAgEMAAAAbqLt_KXIiUuwbJVCp5gEXAAGW2ymdAAAAA==','sinawo.mthiyane@capaciti.org.za','MY SYSTEM IS OFFLINE','2026-12-02 11:51:27','detected','2026-12-02 12:01:31','approved','ticket_created',NULL,1,'2026-12-02 12:01:32',NULL,NULL,NULL),(48,'AQMkADAwATM3ZmYAZS0yOTdiLTM1ZmMtMDACLTAwCgBGAAADAo2Pmn_19EOcRQm4I8QadwcAbqLt_KXIiUuwbJVCp5gEXAAAAgEMAAAAbqLt_KXIiUuwbJVCp5gEXAAGW2ymdQAAAA==','princely.makhwara@capaciti.org.za','I need a New mouse','2026-12-02 12:21:44','detected','2026-12-02 12:33:03','approved','ticket_created',NULL,1,'2026-12-02 12:33:03',NULL,NULL,NULL),(49,'AQMkADAwATM3ZmYAZS0yOTdiLTM1ZmMtMDACLTAwCgBGAAADAo2Pmn_19EOcRQm4I8QadwcAbqLt_KXIiUuwbJVCp5gEXAAAAgEMAAAAbqLt_KXIiUuwbJVCp5gEXAAGW2ymdgAAAA==','princely.makhwara@capaciti.org.za','I need a new keyboard ','2026-12-02 12:41:57','detected','2026-12-02 12:52:02','approved','ticket_created',NULL,1,'2026-12-02 12:52:02',NULL,NULL,NULL),(52,'TMS-RETRY-CONCURRENT-PROCESSING-1796219511337','test@capaciti.org.za','Concurrent Full Retry Ticket Test','2026-12-02 13:51:46','detected','2026-12-02 13:51:46','approved','ticket_created',NULL,2,'2026-12-02 13:51:47',NULL,NULL,NULL),(62,'TMS-CLAIM-TEST-1796219515491','test@capaciti.org.za','Retry Claim Protection Test','2026-12-02 13:51:50','detected','2026-12-02 13:51:50','approved','pending',NULL,1,NULL,'49dd0e29-9d6c-4247-8f58-0e4ed624dabb','2026-12-02 13:51:51','2026-12-02 13:56:51');
/*!40000 ALTER TABLE `email_polling_messages` ENABLE KEYS */;
UNLOCK TABLES;

--
-- Table structure for table `notification_outbox`
--

DROP TABLE IF EXISTS `notification_outbox`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `notification_outbox` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `ticket_id` bigint unsigned NOT NULL,
  `event_key` varchar(191) COLLATE utf8mb4_unicode_ci NOT NULL,
  `notification_type` varchar(50) COLLATE utf8mb4_unicode_ci NOT NULL,
  `recipient_email` varchar(255) COLLATE utf8mb4_unicode_ci NOT NULL,
  `payload` json NOT NULL,
  `status` varchar(20) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'pending',
  `attempts` int unsigned NOT NULL DEFAULT '0',
  `max_attempts` int unsigned NOT NULL DEFAULT '5',
  `available_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `claim_token` char(36) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `claim_expires_at` datetime DEFAULT NULL,
  `last_error` text COLLATE utf8mb4_unicode_ci,
  `sent_at` datetime DEFAULT NULL,
  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_notification_event` (`event_key`),
  KEY `idx_notification_processing` (`status`,`available_at`,`claim_expires_at`),
  KEY `idx_notification_ticket` (`ticket_id`),
  CONSTRAINT `fk_notification_ticket` FOREIGN KEY (`ticket_id`) REFERENCES `tickets` (`id`) ON DELETE RESTRICT
) ENGINE=InnoDB AUTO_INCREMENT=17 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `notification_outbox`
--

LOCK TABLES `notification_outbox` WRITE;
/*!40000 ALTER TABLE `notification_outbox` DISABLE KEYS */;
INSERT INTO `notification_outbox` VALUES (6,3,'worker-renewal-test-20261202-001','worker_renewal_test','worker-test@example.invalid','{\"test\": true}','failed',1,5,'2026-12-02 11:21:05',NULL,NULL,'Temporary claim renewal test completed.',NULL,'2026-12-02 13:21:05','2026-12-02 13:22:54'),(7,3,'worker-heartbeat-test-20261202-001','worker_heartbeat_test','worker-test@example.invalid','{\"test\": true}','failed',1,5,'2026-12-02 11:25:58',NULL,NULL,'Temporary automatic heartbeat test completed.',NULL,'2026-12-02 13:25:58','2026-12-02 13:27:50'),(8,13,'ticket-created:13','ticket_created','princely.makhwara@capaciti.org.za','{\"title\": \"TMS NOTIFICATION INTEGRATION TEST 20261202\", \"status\": \"Open\", \"createdAt\": \"2026-12-02T11:40:38.129Z\", \"description\": \"Testing automatic ticket creation and notification outbox integration.\", \"ticketNumber\": \"TKT-2026-6F7D1FA71E\", \"requesterName\": \"Princely Makhwara\", \"tokenExpiresAt\": \"2027-01-01 11:40:38\", \"trackingBaseUrl\": \"http://localhost:3000/track\", \"encryptedTrackingToken\": {\"iv\": \"XQVTPGjFbKg3KNKz\", \"authTag\": \"h32uJUp7fwkwW6LrOZENAA==\", \"version\": 1, \"algorithm\": \"aes-256-gcm\", \"ciphertext\": \"ks/KZYgAXePnHhDglpeB4jrabov2rhHFMo/hDx8edk5+EbdnSkMvJI6s9A==\"}}','sent',1,5,'2026-12-02 13:40:33',NULL,NULL,NULL,'2026-12-02 11:54:32','2026-12-02 13:40:33','2026-12-02 13:54:32'),(9,14,'ticket-created:14','ticket_created','princely.makhwara@capaciti.org.za','{\"title\": \"TMS NOTIFICATION INTEGRATION TEST 20261202\", \"status\": \"Open\", \"createdAt\": \"2026-12-02T11:43:38.186Z\", \"description\": \"Testing automatic ticket creation and notification outbox integration.\", \"ticketNumber\": \"TKT-2026-815D45198F\", \"requesterName\": \"Princely Makhwara\", \"tokenExpiresAt\": \"2027-01-01 11:43:38\", \"trackingBaseUrl\": \"http://localhost:3000/track\", \"encryptedTrackingToken\": {\"iv\": \"b7qV3hS1aa5/aI7x\", \"authTag\": \"mpUOhSsjU26/uOH0+2BI6g==\", \"version\": 1, \"algorithm\": \"aes-256-gcm\", \"ciphertext\": \"abx0tfnprXF7SuArUYotUjthKR7A7Ad6FOBcrTy8CkYLUxdqCtdSHpz2Pg==\"}}','sent',1,5,'2026-12-02 13:43:33',NULL,NULL,NULL,'2026-12-02 11:54:42','2026-12-02 13:43:33','2026-12-02 13:54:42'),(10,15,'ticket-created:15','ticket_created','sinawo.mthiyane@capaciti.org.za','{\"title\": \"MY SYSTEM IS OFFLINE\", \"status\": \"Open\", \"createdAt\": \"2026-12-02T12:01:37.536Z\", \"description\": \"CAN I PLEASE GET ASSISTANCE ?\", \"ticketNumber\": \"TKT-2026-218DD9D892\", \"requesterName\": \"Sinawo Mthiyane\", \"tokenExpiresAt\": \"2027-01-01 12:01:37\", \"trackingBaseUrl\": \"http://localhost:3000/track\", \"encryptedTrackingToken\": {\"iv\": \"QrMFd4e42OOmOP/t\", \"authTag\": \"AGU73nCrEliHWU7t2oTeEQ==\", \"version\": 1, \"algorithm\": \"aes-256-gcm\", \"ciphertext\": \"TUtgNlgXgxZGDWtA4LWFysUO3sgGtFi+Pdi0gD0n2bJEoFkfPDRLIX6ZXw==\"}}','sent',1,5,'2026-12-02 14:01:32',NULL,NULL,NULL,'2026-12-02 12:01:42','2026-12-02 14:01:32','2026-12-02 14:01:42'),(11,17,'ticket-created:17','ticket_created','princely.makhwara@capaciti.org.za','{\"title\": \"I need a New mouse\", \"status\": \"Open\", \"createdAt\": \"2026-12-02T12:33:09.181Z\", \"description\": \"My mouse is not functional, I need a new one please\", \"ticketNumber\": \"TKT-2026-839A786979\", \"requesterName\": \"Princely Makhwara\", \"tokenExpiresAt\": \"2027-01-01 12:33:08\", \"trackingBaseUrl\": \"http://localhost:3000/track\", \"encryptedTrackingToken\": {\"iv\": \"4UlIczhImmGOaTHA\", \"authTag\": \"7u2gvvVOvgbMCPcVZP0pCw==\", \"version\": 1, \"algorithm\": \"aes-256-gcm\", \"ciphertext\": \"CBRbxPMvUcBVUpdVWihUzpIkI8HS+uCtOuqBlGebUHt96dJQYlcZdIuYzQ==\"}}','sent',1,5,'2026-12-02 14:33:04',NULL,NULL,NULL,'2026-12-02 12:33:12','2026-12-02 14:33:04','2026-12-02 14:33:12'),(12,18,'ticket-created:18','ticket_created','princely.makhwara@capaciti.org.za','{\"title\": \"I need a new keyboard \", \"status\": \"Open\", \"createdAt\": \"2026-12-02T12:52:07.274Z\", \"description\": \"Some keyboard keypads are not working can I please get a new keyboard.\", \"ticketNumber\": \"TKT-2026-D2A34160FD\", \"requesterName\": \"Princely Makhwara\", \"tokenExpiresAt\": \"2027-01-01 12:52:07\", \"trackingBaseUrl\": \"http://localhost:3000/track\", \"encryptedTrackingToken\": {\"iv\": \"9X5zHjJlKwIjzGWq\", \"authTag\": \"MWW8LyQs6ruP27D2Nm+POg==\", \"version\": 1, \"algorithm\": \"aes-256-gcm\", \"ciphertext\": \"6NEyA13Q1If8hu+TDpmiBl4PvIIvyufBVEotNoBlbT02nmwrTeu3l8G74g==\"}}','sent',1,5,'2026-12-02 14:52:02',NULL,NULL,NULL,'2026-12-02 12:52:03','2026-12-02 14:52:02','2026-12-02 14:52:03'),(14,21,'ticket-created:21','ticket_created','test@capaciti.org.za','{\"title\": \"Concurrent Full Retry Ticket Test\", \"status\": \"Open\", \"createdAt\": \"2026-12-02T13:51:52.667Z\", \"description\": \"This is a test email for concurrent retry ticket creation.\", \"ticketNumber\": \"TKT-2026-6A63DFB1E8\", \"requesterName\": \"TMS Concurrent Test\", \"tokenExpiresAt\": \"2027-01-01 13:51:52\", \"trackingBaseUrl\": \"http://localhost:3000/track\", \"encryptedTrackingToken\": {\"iv\": \"vhB6dlWuOpofhf6e\", \"authTag\": \"Y8d8rSyX9fnSF0QbcWhUng==\", \"version\": 1, \"algorithm\": \"aes-256-gcm\", \"ciphertext\": \"lEJ+so4m9gtbVRkVa3GWRBNHRbU0pmIP9HZTU8iCn+Sh8j/TMIDepnMB7w==\"}}','sent',1,5,'2026-12-02 15:51:47',NULL,NULL,NULL,'2026-12-02 13:51:49','2026-12-02 15:51:47','2026-12-02 15:51:49'),(15,22,'ticket-created:22','ticket_created','sinawo.mthiyane@capaciti.org.za','{\"title\": \"TMS TRANSACTION ROLLBACK TEST\", \"status\": \"Open\", \"createdAt\": \"2026-12-02T13:51:56.610Z\", \"description\": \"Testing MySQL transaction rollback.\", \"ticketNumber\": \"TKT-2026-B5547034A8\", \"requesterName\": \"Rollback Test\", \"tokenExpiresAt\": \"2027-01-01 13:51:56\", \"trackingBaseUrl\": \"http://localhost:3000/track\", \"encryptedTrackingToken\": {\"iv\": \"CIHjLG4gU98pWTPp\", \"authTag\": \"7NMIw/TVGwSmnmizGn5WTg==\", \"version\": 1, \"algorithm\": \"aes-256-gcm\", \"ciphertext\": \"tOoOxepzt4Adb52ezKK9dy0XRcIyOkIazumIbRldbrd7ADLDaz/mINTpcA==\"}}','sent',1,5,'2026-12-02 15:51:51',NULL,NULL,NULL,'2026-12-02 13:51:58','2026-12-02 15:51:51','2026-12-02 15:51:58'),(16,23,'ticket-created:23','ticket_created','test@capaciti.org.za','{\"title\": \"Retry Claim Protection Test\", \"status\": \"Open\", \"createdAt\": \"2026-12-02T13:51:56.623Z\", \"description\": \"Testing database-level retry claim protection.\", \"ticketNumber\": \"TKT-2026-4FE49CA816\", \"requesterName\": \"Retry Protection Test\", \"tokenExpiresAt\": \"2027-01-01 13:51:56\", \"trackingBaseUrl\": \"http://localhost:3000/track\", \"encryptedTrackingToken\": {\"iv\": \"gduR5nCL/dSzi6lG\", \"authTag\": \"gokGisSAwAyM7023Purn1Q==\", \"version\": 1, \"algorithm\": \"aes-256-gcm\", \"ciphertext\": \"DNFxE4N6P5tQ0YWm545nQ/XInXA6KGXclGVwAmoB2WlEVk+HFkhKFLtrjg==\"}}','sent',1,5,'2026-12-02 15:51:51',NULL,NULL,NULL,'2026-12-02 13:52:09','2026-12-02 15:51:51','2026-12-02 15:52:09');
/*!40000 ALTER TABLE `notification_outbox` ENABLE KEYS */;
UNLOCK TABLES;

--
-- Table structure for table `staff_users`
--

DROP TABLE IF EXISTS `staff_users`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `staff_users` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `microsoft_tenant_id` varchar(36) COLLATE utf8mb4_unicode_ci NOT NULL,
  `microsoft_user_id` varchar(36) COLLATE utf8mb4_unicode_ci NOT NULL,
  `full_name` varchar(150) COLLATE utf8mb4_unicode_ci NOT NULL,
  `email` varchar(255) COLLATE utf8mb4_unicode_ci NOT NULL,
  `role` enum('admin','support') COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'support',
  `is_active` tinyint(1) NOT NULL DEFAULT '1',
  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_staff_microsoft_identity` (`microsoft_tenant_id`,`microsoft_user_id`),
  KEY `idx_staff_email` (`email`),
  KEY `idx_staff_role` (`role`),
  KEY `idx_staff_active` (`is_active`)
) ENGINE=InnoDB AUTO_INCREMENT=2 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `staff_users`
--

LOCK TABLES `staff_users` WRITE;
/*!40000 ALTER TABLE `staff_users` DISABLE KEYS */;
INSERT INTO `staff_users` VALUES (1,'9188040d-6c67-4c5b-b112-36a304b66dad','00000000-0000-0000-a6f9-6b3bb68e9762','Princely Makhwara','princelymakhwara@gmail.com','admin',1,'2026-12-02 15:33:57','2026-12-02 15:33:57');
/*!40000 ALTER TABLE `staff_users` ENABLE KEYS */;
UNLOCK TABLES;

--
-- Table structure for table `ticket_access_tokens`
--

DROP TABLE IF EXISTS `ticket_access_tokens`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `ticket_access_tokens` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `ticket_id` bigint unsigned NOT NULL,
  `token_hash` char(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `expires_at` datetime NOT NULL,
  `revoked_at` datetime DEFAULT NULL,
  `last_accessed_at` datetime DEFAULT NULL,
  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_ticket_access_token_hash` (`token_hash`),
  KEY `idx_ticket_access_token_ticket` (`ticket_id`),
  KEY `idx_ticket_access_token_expiry` (`expires_at`),
  CONSTRAINT `fk_ticket_access_token_ticket` FOREIGN KEY (`ticket_id`) REFERENCES `tickets` (`id`) ON DELETE RESTRICT
) ENGINE=InnoDB AUTO_INCREMENT=15 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `ticket_access_tokens`
--

LOCK TABLES `ticket_access_tokens` WRITE;
/*!40000 ALTER TABLE `ticket_access_tokens` DISABLE KEYS */;
INSERT INTO `ticket_access_tokens` VALUES (3,13,'fa27dbc39d7ced5b8109d6c1991c1ab7e77794646be15d1b3ed326a93ec04b2c','2027-01-01 11:40:38',NULL,'2026-12-02 12:29:22','2026-12-02 13:40:33'),(4,14,'7415360f61d68280d53c10a2f23a9b72a04b3b56b111383666a45d9f2e3c3d38','2027-01-01 11:43:38',NULL,'2026-12-02 12:27:06','2026-12-02 13:43:33'),(5,15,'24004b41c36c0674a6d0d02068d4d46556617e1abd10297a375a09f60cf8c1e7','2027-01-01 12:01:37',NULL,NULL,'2026-12-02 14:01:32'),(8,14,'96012c1801276c53b74242a7c0ec0a6d7bd225ba3a0ae17181293bdec84ec93c','2026-12-02 12:17:41',NULL,NULL,'2026-12-02 14:18:41'),(9,17,'3998b3bc5ef51813d3744085c451e23395afe687fc206bc744eb4ae6b73db6ad','2027-01-01 12:33:08',NULL,'2026-12-02 12:33:35','2026-12-02 14:33:04'),(10,18,'833f66c55006819fd3939241d1bb3f2e07050d42ea0ee6097792d7a0cb48da63','2027-01-01 12:52:07',NULL,'2026-12-02 12:52:33','2026-12-02 14:52:02'),(12,21,'11aad03a091b34299d9ac0681cace795f1c9ad7a09aa38b63144b5787c346379','2027-01-01 13:51:52',NULL,NULL,'2026-12-02 15:51:47'),(13,22,'52055935e8a0dfc4f01957d594b8c1c1e5188ad1a4e24f6454347b55834eb9e9','2027-01-01 13:51:56',NULL,NULL,'2026-12-02 15:51:51'),(14,23,'fd075a7f3706e2bc47079141668815f2885959d74309febced8e5ebe23ad7574','2027-01-01 13:51:56',NULL,NULL,'2026-12-02 15:51:51');
/*!40000 ALTER TABLE `ticket_access_tokens` ENABLE KEYS */;
UNLOCK TABLES;

--
-- Table structure for table `ticket_email_messages`
--

DROP TABLE IF EXISTS `ticket_email_messages`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `ticket_email_messages` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `ticket_id` bigint unsigned NOT NULL,
  `graph_message_id` varchar(512) COLLATE utf8mb4_unicode_ci NOT NULL,
  `internet_message_id` varchar(512) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `conversation_id` varchar(512) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `sender_email` varchar(255) COLLATE utf8mb4_unicode_ci NOT NULL,
  `subject` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `received_at` datetime DEFAULT NULL,
  `direction` varchar(20) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'incoming',
  `processing_status` varchar(30) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'processed',
  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `graph_message_id` (`graph_message_id`),
  KEY `fk_email_ticket` (`ticket_id`),
  KEY `idx_conversation_id` (`conversation_id`),
  CONSTRAINT `fk_email_ticket` FOREIGN KEY (`ticket_id`) REFERENCES `tickets` (`id`) ON DELETE RESTRICT
) ENGINE=InnoDB AUTO_INCREMENT=22 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `ticket_email_messages`
--

LOCK TABLES `ticket_email_messages` WRITE;
/*!40000 ALTER TABLE `ticket_email_messages` DISABLE KEYS */;
INSERT INTO `ticket_email_messages` VALUES (1,1,'TMS-TEST-EMAIL-001',NULL,NULL,'employee@example.com','Wi-Fi connection problem','2026-12-01 09:27:51','incoming','processed','2026-12-01 11:27:49'),(2,2,'AQMkADAwATM3ZmYAZS0yOTdiLTM1ZmMtMDACLTAwCgBGAAADAo2Pmn_19EOcRQm4I8QadwcAbqLt_KXIiUuwbJVCp5gEXAAAAgEMAAAAbqLt_KXIiUuwbJVCp5gEXAAGWo5xygAAAA==',NULL,NULL,'princely.makhwara@capaciti.org.za','[TMS TEST] Outlook mailbox verification','2026-12-01 09:45:46','incoming','processed','2026-12-01 13:21:04'),(3,3,'AQMkADAwATM3ZmYAZS0yOTdiLTM1ZmMtMDACLTAwCgBGAAADAo2Pmn_19EOcRQm4I8QadwcAbqLt_KXIiUuwbJVCp5gEXAAAAgEMAAAAbqLt_KXIiUuwbJVCp5gEXAAGW2ymcAAAAA==',NULL,NULL,'sinawo.mthiyane@capaciti.org.za','TMS AUTOMATIC TICKET CREATION TEST','2026-12-02 07:10:04','incoming','processed','2026-12-02 09:20:04'),(12,13,'AQMkADAwATM3ZmYAZS0yOTdiLTM1ZmMtMDACLTAwCgBGAAADAo2Pmn_19EOcRQm4I8QadwcAbqLt_KXIiUuwbJVCp5gEXAAAAgEMAAAAbqLt_KXIiUuwbJVCp5gEXAAGW2ymcgAAAA==',NULL,NULL,'princely.makhwara@capaciti.org.za','TMS NOTIFICATION INTEGRATION TEST 20261202','2026-12-02 11:30:32','incoming','processed','2026-12-02 13:40:33'),(13,14,'AQMkADAwATM3ZmYAZS0yOTdiLTM1ZmMtMDACLTAwCgBGAAADAo2Pmn_19EOcRQm4I8QadwcAbqLt_KXIiUuwbJVCp5gEXAAAAgEMAAAAbqLt_KXIiUuwbJVCp5gEXAAGW2ymcwAAAA==',NULL,NULL,'princely.makhwara@capaciti.org.za','TMS NOTIFICATION INTEGRATION TEST 20261202','2026-12-02 11:33:24','incoming','processed','2026-12-02 13:43:33'),(14,15,'AQMkADAwATM3ZmYAZS0yOTdiLTM1ZmMtMDACLTAwCgBGAAADAo2Pmn_19EOcRQm4I8QadwcAbqLt_KXIiUuwbJVCp5gEXAAAAgEMAAAAbqLt_KXIiUuwbJVCp5gEXAAGW2ymdAAAAA==',NULL,NULL,'sinawo.mthiyane@capaciti.org.za','MY SYSTEM IS OFFLINE','2026-12-02 11:51:27','incoming','processed','2026-12-02 14:01:32'),(15,17,'AQMkADAwATM3ZmYAZS0yOTdiLTM1ZmMtMDACLTAwCgBGAAADAo2Pmn_19EOcRQm4I8QadwcAbqLt_KXIiUuwbJVCp5gEXAAAAgEMAAAAbqLt_KXIiUuwbJVCp5gEXAAGW2ymdQAAAA==',NULL,NULL,'princely.makhwara@capaciti.org.za','I need a New mouse','2026-12-02 12:21:44','incoming','processed','2026-12-02 14:33:04'),(16,18,'AQMkADAwATM3ZmYAZS0yOTdiLTM1ZmMtMDACLTAwCgBGAAADAo2Pmn_19EOcRQm4I8QadwcAbqLt_KXIiUuwbJVCp5gEXAAAAgEMAAAAbqLt_KXIiUuwbJVCp5gEXAAGW2ymdgAAAA==',NULL,NULL,'princely.makhwara@capaciti.org.za','I need a new keyboard ','2026-12-02 12:41:57','incoming','processed','2026-12-02 14:52:02'),(19,21,'TMS-RETRY-CONCURRENT-PROCESSING-1796219511337',NULL,NULL,'test@capaciti.org.za','Concurrent Full Retry Ticket Test','2026-12-02 13:51:52','incoming','processed','2026-12-02 15:51:47'),(20,22,'TMS-ROLLBACK-TEST-1796219516035',NULL,NULL,'sinawo.mthiyane@capaciti.org.za','TMS TRANSACTION ROLLBACK TEST','2026-12-02 13:51:56','incoming','processed','2026-12-02 15:51:51');
/*!40000 ALTER TABLE `ticket_email_messages` ENABLE KEYS */;
UNLOCK TABLES;

--
-- Table structure for table `ticket_status_history`
--

DROP TABLE IF EXISTS `ticket_status_history`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `ticket_status_history` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `ticket_id` bigint unsigned NOT NULL,
  `previous_status` varchar(30) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `new_status` varchar(30) COLLATE utf8mb4_unicode_ci NOT NULL,
  `changed_by` bigint unsigned DEFAULT NULL,
  `changed_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `idx_ticket_status_history` (`ticket_id`,`changed_at`),
  CONSTRAINT `fk_status_ticket` FOREIGN KEY (`ticket_id`) REFERENCES `tickets` (`id`) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `ticket_status_history`
--

LOCK TABLES `ticket_status_history` WRITE;
/*!40000 ALTER TABLE `ticket_status_history` DISABLE KEYS */;
/*!40000 ALTER TABLE `ticket_status_history` ENABLE KEYS */;
UNLOCK TABLES;

--
-- Table structure for table `ticket_updates`
--

DROP TABLE IF EXISTS `ticket_updates`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `ticket_updates` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `ticket_id` bigint unsigned NOT NULL,
  `author_type` varchar(20) COLLATE utf8mb4_unicode_ci NOT NULL,
  `author_id` bigint unsigned DEFAULT NULL,
  `message` longtext COLLATE utf8mb4_unicode_ci NOT NULL,
  `is_internal` tinyint(1) NOT NULL DEFAULT '0',
  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `idx_ticket_updates` (`ticket_id`,`created_at`),
  CONSTRAINT `fk_update_ticket` FOREIGN KEY (`ticket_id`) REFERENCES `tickets` (`id`) ON DELETE RESTRICT
) ENGINE=InnoDB AUTO_INCREMENT=19 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `ticket_updates`
--

LOCK TABLES `ticket_updates` WRITE;
/*!40000 ALTER TABLE `ticket_updates` DISABLE KEYS */;
INSERT INTO `ticket_updates` VALUES (1,1,'employee',NULL,'Hello Support Team,\n I cannot connect to the company Wi-Fi.',0,'2026-12-01 11:27:49'),(2,2,'employee',NULL,'Hello Support Team, \n I am experiencing problems connecting to the company Wi-Fi. The connection keeps disconnecting, and I cannot access the internet. \n Please assist. \n Thank you.',0,'2026-12-01 13:21:04'),(3,3,'employee',NULL,'Hello Support Team, I am testing the automatic ticket creation feature of the Ticket Management System. Please record this as a new support request. Thank you. has context menu',0,'2026-12-02 09:20:04'),(9,13,'employee',NULL,'Testing automatic ticket creation and notification outbox integration.',0,'2026-12-02 13:40:33'),(10,14,'employee',NULL,'Testing automatic ticket creation and notification outbox integration.',0,'2026-12-02 13:43:33'),(11,15,'employee',NULL,'CAN I PLEASE GET ASSISTANCE ?',0,'2026-12-02 14:01:32'),(13,17,'employee',NULL,'My mouse is not functional, I need a new one please',0,'2026-12-02 14:33:04'),(14,18,'employee',NULL,'Some keyboard keypads are not working can I please get a new keyboard.',0,'2026-12-02 14:52:02'),(16,21,'employee',NULL,'This is a test email for concurrent retry ticket creation.',0,'2026-12-02 15:51:47'),(17,22,'employee',NULL,'Testing MySQL transaction rollback.',0,'2026-12-02 15:51:51');
/*!40000 ALTER TABLE `ticket_updates` ENABLE KEYS */;
UNLOCK TABLES;

--
-- Table structure for table `tickets`
--

DROP TABLE IF EXISTS `tickets`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `tickets` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `ticket_number` varchar(30) COLLATE utf8mb4_unicode_ci NOT NULL,
  `requester_name` varchar(150) COLLATE utf8mb4_unicode_ci NOT NULL,
  `requester_email` varchar(255) COLLATE utf8mb4_unicode_ci NOT NULL,
  `title` varchar(255) COLLATE utf8mb4_unicode_ci NOT NULL,
  `description` longtext COLLATE utf8mb4_unicode_ci NOT NULL,
  `category` varchar(100) COLLATE utf8mb4_unicode_ci DEFAULT 'General Support',
  `priority` varchar(20) COLLATE utf8mb4_unicode_ci DEFAULT 'Normal',
  `status` varchar(30) COLLATE utf8mb4_unicode_ci DEFAULT 'Open',
  `source` varchar(20) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'email',
  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `ticket_number` (`ticket_number`),
  KEY `idx_requester_email` (`requester_email`),
  KEY `idx_status` (`status`),
  KEY `idx_created_at` (`created_at`)
) ENGINE=InnoDB AUTO_INCREMENT=24 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `tickets`
--

LOCK TABLES `tickets` WRITE;
/*!40000 ALTER TABLE `tickets` DISABLE KEYS */;
INSERT INTO `tickets` VALUES (1,'TKT-2026-694DAB8CF6','Test Employee','employee@example.com','Wi-Fi connection problem','Hello Support Team,\n I cannot connect to the company Wi-Fi.','General Support','Normal','Open','email','2026-12-01 11:27:49','2026-12-01 11:27:49'),(2,'TKT-2026-864000AB43','Princely Makhwara','princely.makhwara@capaciti.org.za','[TMS TEST] Outlook mailbox verification','Hello Support Team, \n I am experiencing problems connecting to the company Wi-Fi. The connection keeps disconnecting, and I cannot access the internet. \n Please assist. \n Thank you.','General Support','Normal','Open','email','2026-12-01 13:21:03','2026-12-01 13:21:03'),(3,'TKT-2026-766D70987F','Sinawo Mthiyane','sinawo.mthiyane@capaciti.org.za','TMS AUTOMATIC TICKET CREATION TEST','Hello Support Team, I am testing the automatic ticket creation feature of the Ticket Management System. Please record this as a new support request. Thank you. has context menu','General Support','Normal','Open','email','2026-12-02 09:20:04','2026-12-02 09:20:04'),(13,'TKT-2026-6F7D1FA71E','Princely Makhwara','princely.makhwara@capaciti.org.za','TMS NOTIFICATION INTEGRATION TEST 20261202','Testing automatic ticket creation and notification outbox integration.','General Support','Normal','Open','email','2026-12-02 13:40:33','2026-12-02 13:40:33'),(14,'TKT-2026-815D45198F','Princely Makhwara','princely.makhwara@capaciti.org.za','TMS NOTIFICATION INTEGRATION TEST 20261202','Testing automatic ticket creation and notification outbox integration.','General Support','Normal','Open','email','2026-12-02 13:43:33','2026-12-02 13:43:33'),(15,'TKT-2026-218DD9D892','Sinawo Mthiyane','sinawo.mthiyane@capaciti.org.za','MY SYSTEM IS OFFLINE','CAN I PLEASE GET ASSISTANCE ?','General Support','Normal','Open','email','2026-12-02 14:01:32','2026-12-02 14:01:32'),(17,'TKT-2026-839A786979','Princely Makhwara','princely.makhwara@capaciti.org.za','I need a New mouse','My mouse is not functional, I need a new one please','General Support','Normal','Open','email','2026-12-02 14:33:03','2026-12-02 14:33:03'),(18,'TKT-2026-D2A34160FD','Princely Makhwara','princely.makhwara@capaciti.org.za','I need a new keyboard ','Some keyboard keypads are not working can I please get a new keyboard.','General Support','Normal','Open','email','2026-12-02 14:52:02','2026-12-02 14:52:02'),(21,'TKT-2026-6A63DFB1E8','TMS Concurrent Test','test@capaciti.org.za','Concurrent Full Retry Ticket Test','This is a test email for concurrent retry ticket creation.','General Support','Normal','Open','email','2026-12-02 15:51:47','2026-12-02 15:51:47'),(22,'TKT-2026-B5547034A8','Rollback Test','sinawo.mthiyane@capaciti.org.za','TMS TRANSACTION ROLLBACK TEST','Testing MySQL transaction rollback.','General Support','Normal','Open','email','2026-12-02 15:51:51','2026-12-02 15:51:51'),(23,'TKT-2026-4FE49CA816','Retry Protection Test','test@capaciti.org.za','Retry Claim Protection Test','Testing database-level retry claim protection.','General Support','Normal','Open','email','2026-12-02 15:51:51','2026-12-02 15:51:51');
/*!40000 ALTER TABLE `tickets` ENABLE KEYS */;
UNLOCK TABLES;

--
-- Dumping events for database 'ticket_management_system'
--

--
-- Dumping routines for database 'ticket_management_system'
--
/*!40103 SET TIME_ZONE=@OLD_TIME_ZONE */;

/*!40101 SET SQL_MODE=@OLD_SQL_MODE */;
/*!40014 SET FOREIGN_KEY_CHECKS=@OLD_FOREIGN_KEY_CHECKS */;
/*!40014 SET UNIQUE_CHECKS=@OLD_UNIQUE_CHECKS */;
/*!40101 SET CHARACTER_SET_CLIENT=@OLD_CHARACTER_SET_CLIENT */;
/*!40101 SET CHARACTER_SET_RESULTS=@OLD_CHARACTER_SET_RESULTS */;
/*!40101 SET COLLATION_CONNECTION=@OLD_COLLATION_CONNECTION */;
/*!40111 SET SQL_NOTES=@OLD_SQL_NOTES */;

-- Dump completed on 2026-12-03  9:15:54
