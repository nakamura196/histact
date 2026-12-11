-- CreateEnum
CREATE TYPE "ResourceKind" AS ENUM ('activity', 'entity', 'agent', 'profile', 'schema', 'other');

-- CreateTable
CREATE TABLE "api_keys" (
    "id" UUID NOT NULL,
    "user_id" TEXT NOT NULL,
    "hash" TEXT NOT NULL,
    "prefix" TEXT NOT NULL,
    "label" TEXT,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "last_used_at" TIMESTAMPTZ(6),

    CONSTRAINT "api_keys_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "projects" (
    "id" TEXT NOT NULL,
    "graph_uri" TEXT NOT NULL,
    "title" TEXT,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "projects_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "resources" (
    "id" UUID NOT NULL,
    "project_id" TEXT NOT NULL,
    "uri" TEXT NOT NULL,
    "kind" "ResourceKind" NOT NULL,
    "types" TEXT[],
    "props" JSONB NOT NULL DEFAULT '{}',
    "label" TEXT,
    "started_at" TEXT,
    "ended_at" TEXT,
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_by" TEXT,
    "updated_by" TEXT,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,
    "deleted_at" TIMESTAMPTZ(6),

    CONSTRAINT "resources_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "api_keys_hash_key" ON "api_keys"("hash");

-- CreateIndex
CREATE INDEX "api_keys_user_id_idx" ON "api_keys"("user_id");

-- CreateIndex
CREATE UNIQUE INDEX "projects_graph_uri_key" ON "projects"("graph_uri");

-- CreateIndex
CREATE INDEX "resources_project_id_kind_created_at_idx" ON "resources"("project_id", "kind", "created_at" DESC);

-- CreateIndex
CREATE INDEX "resources_types_idx" ON "resources" USING GIN ("types");

-- CreateIndex
CREATE INDEX "resources_props_idx" ON "resources" USING GIN ("props" jsonb_path_ops);

-- CreateIndex
CREATE UNIQUE INDEX "resources_project_id_uri_key" ON "resources"("project_id", "uri");

-- AddForeignKey
ALTER TABLE "resources" ADD CONSTRAINT "resources_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "projects"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
