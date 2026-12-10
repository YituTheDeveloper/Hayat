import { Global, Injectable, Module, OnModuleDestroy } from "@nestjs/common";
import { createDatabase, type DatabaseConnection, type HayatDatabase } from "@hayat/database";

@Injectable()
export class DatabaseService implements OnModuleDestroy {
  private readonly connection: DatabaseConnection;
  readonly db: HayatDatabase;

  constructor() {
    this.connection = createDatabase(process.env.DATABASE_URL);
    this.db = this.connection.db;
  }

  async onModuleDestroy(): Promise<void> {
    await this.connection.pool.end();
  }
}

@Global()
@Module({ providers: [DatabaseService], exports: [DatabaseService] })
export class DatabaseModule {}
