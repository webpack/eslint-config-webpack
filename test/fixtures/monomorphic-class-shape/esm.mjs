export default class EsmBase {
	fromField = 1;

	constructor() {
		this.init();
	}

	init() {
		this.fromInit = 1;
	}
}

export class EsmChild extends EsmBase {
	constructor() {
		super();
		this.fromEsmChild = 1;
	}
}
