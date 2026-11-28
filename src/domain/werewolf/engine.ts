export class WerewolfEngine {
  public on(event: string, callback: (...args: any[]) => void): void {}
  public wolvesAlive(): string[] { return []; }
  public aliveIds(): string[] { return []; }
  public addPlayer(userId: string): void {}
  public snapshotFor(userId: string): any { return {}; }
  public start(config: any): void {}
  public nightAction(userId: string, target: string): void {}
  public vote(userId: string, target: string): void {}
}
